// P4 leagues — unit tests for the PURE league module (src/lib/leagueCore.ts): results derived from a round via
// golf.ts, course handicap, flights (bands + manual), substitutes (count / don't count), weekly finish points
// with ties split, season standings with drop-worst-N and tied positions, and validation.
// Run: node worker/p4_league_core_test.mjs
import { build } from "esbuild";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { tmpdir } from "os";
const here = dirname(fileURLToPath(import.meta.url));
const out = join(tmpdir(), `leaguecore_${process.pid}.mjs`);
await build({ entryPoints: [join(here, "../src/lib/leagueCore.ts")], bundle: true, format: "esm", outfile: out, logLevel: "silent" });
const L = await import(out);

let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : (fail++, console.log("FAIL:", m)); };

const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const course18 = PARS.map((par, i) => ({ num: i + 1, par, yards: 300 + i, si: SI[i] }));
const round = (players, scores, holes = course18) => ({ code: "RND1", name: "r", formats: { net: true }, handicapMode: "perHole", players, course: holes, scores, createdAt: 0, courseName: "Test CC" });
const card = (arr, holes = course18) => Object.fromEntries(holes.map((h, i) => [h.num, arr[i]]).filter(([, v]) => v != null));
const season = (o = {}) => { const s = L.cleanSeason({ name: "Summer", start: "2026-05-01", end: "2026-09-30", ...o }, "s1"); if (s.error) throw new Error(s.error); return s; };
const res = (memberId, toParNet, extra = {}) => ({ memberId, playedBy: memberId, isSub: false, hcpIndex: 0, courseHcp: 0, provisionalHcp: false, holeNums: [], pars: [], sis: [], yards: [], scores: [], pops: [], thru: 18, holes: 18, complete: true, gross: 72 + toParNet, net: 72 + toParNet, toParGross: toParNet, toParNet, stableford: 36 - toParNet, roundCode: "R", courseName: "", submittedAt: 0, ...extra });
const ev = (id, results, o = {}) => ({ id, seasonId: "s1", date: o.date || "2026-06-0" + id.slice(-1), holes: 18, course: null, subs: [], results: Object.fromEntries(results.map((r) => [r.memberId, r])), ...o });

// ---- resultFromRound reuses golf.ts totals ----
{
  const fives = Array(18).fill(5); // gross 90
  const st = round([{ id: "p1", name: "Ann", hcp: 30 }], { p1: card(fives) });
  const r = L.resultFromRound(st, "p1", { memberId: "m1", playedBy: "Ann", isSub: false, hcpIndex: 12, eventHoles: 18 });
  ok(r.gross === 90 && r.toParGross === 18, `gross 90 / +18 (got ${r.gross}/${r.toParGross})`);
  ok(r.courseHcp === 12 && r.net === 78 && r.toParNet === 6, `league index 12 → net 78 (+6), not the round's hcp 30 (got ${r.net})`);
  ok(r.pops.reduce((a, b) => a + b, 0) === 12, "handicap dots total the course handicap");
  ok(r.complete && r.thru === 18, "18 of 18 → complete");
  ok(r.stableford === 18 * 2 - 6, `net Stableford from golf.ts points (got ${r.stableford})`);
  const prov = L.resultFromRound(st, "p1", { memberId: "m1", playedBy: "Ann", isSub: false, hcpIndex: null, eventHoles: 18 });
  ok(prov.provisionalHcp && prov.courseHcp === 30, "no league index → the round card's handicap is used and flagged provisional");
  const part = L.resultFromRound(round([{ id: "p1", name: "Ann", hcp: 0 }], { p1: card([4, 5, 3, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null]) }), "p1", { memberId: "m1", playedBy: "Ann", isSub: false, hcpIndex: 0, eventHoles: 18 });
  ok(!part.complete && part.thru === 3, "partial card is not complete");
  const nine = course18.slice(0, 9);
  const r9 = L.resultFromRound(round([{ id: "p1", name: "Ann", hcp: 0 }], { p1: card(Array(9).fill(5), nine) }, nine), "p1", { memberId: "m1", playedBy: "Ann", isSub: false, hcpIndex: 10, eventHoles: 9 });
  ok(r9.complete && r9.holes === 9, "9-hole event completes on 9 holes");
  ok(r9.pops.reduce((a, b) => a + b, 0) === 5, `18-hole index 10 over the front nine's real SIs gives 5 strokes (got ${r9.pops.reduce((a, b) => a + b, 0)})`);
  const r18on9 = L.resultFromRound(round([{ id: "p1", name: "Ann", hcp: 0 }], { p1: card(Array(9).fill(5), nine) }, nine), "p1", { memberId: "m1", playedBy: "Ann", isSub: false, hcpIndex: 10, eventHoles: 18 });
  ok(!r18on9.complete, "a 9-hole round does not complete an 18-hole event");
}

// ---- course handicap ----
{
  ok(L.courseHandicap(10.4, null, PARS) === 10, "no rating/slope → rounded index");
  const c = { id: "c", name: "x", holeNums: [], pars: null, si: null, yards: null, rating: 73.1, slope: 131 };
  ok(L.courseHandicap(10, c, PARS) === Math.round(10 * 131 / 113 + (73.1 - 72)), "WHS: index × slope/113 + (rating − par)");
  ok(L.courseHandicap(10, c, PARS.slice(0, 9)) === 10, "an 18-hole rating is not applied to a nine");
  ok(L.courseHandicap(-2, null, PARS) === 0, "plus index treated as scratch (strokes received only)");
  ok(L.courseHandicap(null, null, PARS) === 0, "no index → 0");
}

// ---- flights ----
{
  const ms = [{ id: "a", name: "A", hcp: 4 }, { id: "b", name: "B", hcp: 9.9 }, { id: "c", name: "C", hcp: 10 }, { id: "d", name: "D", hcp: 25 }, { id: "e", name: "E", hcp: null }];
  const f = L.assignFlights(ms, season({ flightMode: "bands", bands: [{ name: "B", max: 18.9 }, { name: "A", max: 9.9 }, { name: "C", max: null }] }));
  ok(f.a === "A" && f.b === "A" && f.c === "B" && f.d === "C", `bands by handicap, inclusive limits, any order (${JSON.stringify(f)})`);
  ok(f.e === "C", "no handicap → last (highest) flight");
  ok(L.flightOrder(season({ flightMode: "bands", bands: [{ name: "B", max: 18.9 }, { name: "A", max: 9.9 }, { name: "C", max: null }] })).join("") === "ABC", "flight order low → high");
  const fm = L.assignFlights([{ id: "a", name: "A", hcp: 4, flight: "Gold" }, { id: "b", name: "B", hcp: 9, flight: "Nope" }], season({ flightMode: "manual", bands: [{ name: "Gold", max: null }, { name: "Silver", max: null }] }));
  ok(fm.a === "Gold" && fm.b === "Gold", "manual: assigned flight kept; unknown flight → first flight");
  const fn = L.assignFlights(ms, season());
  ok(Object.values(fn).every((x) => x === ""), "no flights → one field");
}

// ---- weekly leaderboard: ties split points, per flight ----
{
  const s = season({ points: [10, 8, 6, 5], participation: 1 });
  const ms = ["a", "b", "c", "d", "e", "f"].map((id) => ({ id, name: id.toUpperCase(), hcp: 0 }));
  const flights = L.assignFlights(ms, s);
  const e = ev("e1", [res("a", -2), res("b", 0), res("c", 0), res("d", 3), res("e", 4), res("f", 5)]);
  const lb = L.eventLeaderboard(e, s, ms, flights)[0].rows;
  ok(lb[0].memberId === "a" && lb[0].points === 10 && lb[0].pos === "1", "winner 10");
  ok(lb[1].pos === "T2" && lb[2].pos === "T2" && lb[1].points === 7 && lb[2].points === 7, `tie for 2nd splits 8+6 → 7 each (${lb[1].points})`);
  ok(lb[3].pos === "4" && lb[3].points === 5, "next place keeps its position (4th) and points");
  ok(lb[4].points === 1 && lb[5].points === 1, "below the table → participation points");
  const t3 = L.eventLeaderboard(ev("e2", [res("a", 0), res("b", 0), res("c", 0)]), s, ms, flights)[0].rows;
  ok(t3.every((r) => r.points === 8 && r.pos === "T1"), "three-way tie for 1st → (10+8+6)/3 = 8");
  const t5 = L.eventLeaderboard(ev("e3", [res("a", 0), res("b", 1), res("c", 1), res("d", 1), res("e", 1)]), s, ms, flights)[0].rows;
  ok(t5[1].points === L.splitPoints(s, 1, 4) && t5[1].points === 5, `tie spanning past the table mixes participation (8+6+5+1)/4 = 5 (got ${t5[1].points})`);
  const sb = season({ format: "stableford" });
  const st = L.eventLeaderboard(ev("e4", [res("a", 0, { stableford: 30 }), res("b", 0, { stableford: 38 })]), sb, ms, flights)[0].rows;
  ok(st[0].memberId === "b" && st[0].display === "38 pts", "stableford: most points wins");
  const sg = season({ format: "gross" });
  const g = L.eventLeaderboard(ev("e5", [res("a", 0, { toParGross: 9, toParNet: -3 }), res("b", 0, { toParGross: 2, toParNet: 2 })]), sg, ms, flights)[0].rows;
  ok(g[0].memberId === "b" && g[0].display === "+2", "gross: lowest gross to par wins regardless of net");
  const inc = L.eventLeaderboard(ev("e6", [res("a", 0), res("b", -5, { complete: false, thru: 12 })]), s, ms, flights)[0].rows;
  ok(inc[0].memberId === "a" && inc[1].counted === false && inc[1].points === 0 && /Thru 12/.test(inc[1].note), "an unfinished card is shown but not ranked");
  // flights
  const sf = season({ flightMode: "bands", bands: [{ name: "A", max: 9.9 }, { name: "B", max: null }] });
  const mf = [{ id: "a", name: "A", hcp: 2 }, { id: "b", name: "B", hcp: 5 }, { id: "c", name: "C", hcp: 15 }, { id: "d", name: "D", hcp: 20 }];
  const ff = L.eventLeaderboard(ev("e7", [res("a", 1), res("b", 0), res("c", 5), res("d", -1)]), sf, mf, L.assignFlights(mf, sf));
  ok(ff.length === 2 && ff[0].flight === "A" && ff[1].flight === "B", "one board per flight");
  ok(ff[0].rows[0].memberId === "b" && ff[0].rows[0].points === 10 && ff[1].rows[0].memberId === "d" && ff[1].rows[0].points === 10, "each flight has its own winner and points");
}

// ---- substitutes ----
{
  const ms = [{ id: "a", name: "Ann", hcp: 10 }, { id: "b", name: "Bo", hcp: 10 }, { id: "c", name: "Cy", hcp: 10 }];
  const subs = [{ memberId: "b", name: "Sid Sub", hcp: 8 }];
  const m = L.matchPlayers([{ id: "p1", name: "ann" }, { id: "p2", name: "Sid  Sub" }, { id: "p3", name: "Bo" }, { id: "p4", name: "Stranger" }], ms, subs);
  ok(m.length === 2, `Ann + the sub match; a member with a sub isn't also credited; strangers don't match (${JSON.stringify(m)})`);
  ok(m.find((x) => x.playerId === "p2")?.memberId === "b" && m.find((x) => x.playerId === "p2")?.isSub, "sub's card is credited to the member they replace");
  const e = ev("e1", [res("a", 2), res("b", -4, { isSub: true, playedBy: "Sid Sub" }), res("c", 0)]);
  const counts = L.eventLeaderboard(e, season({ subsCount: true }), ms, L.assignFlights(ms, season()))[0].rows;
  ok(counts[0].memberId === "b" && counts[0].isSub && counts[0].points === 10, "subs count: the sub's finish earns points for the member");
  const no = L.eventLeaderboard(e, season({ subsCount: false }), ms, L.assignFlights(ms, season()))[0].rows;
  ok(no[0].memberId === "c" && no[0].points === 10 && no[1].memberId === "a" && no[1].points === 8, "subs don't count: ranking excludes the sub");
  const sr = no.find((r) => r.memberId === "b");
  ok(sr && !sr.counted && sr.points === 0 && /not counted/.test(sr.note), "…and the sub is listed as not counted");
}

// ---- season standings, drop-worst, tied positions ----
{
  const ms = [{ id: "a", name: "Ann", hcp: 1 }, { id: "b", name: "Bo", hcp: 1 }, { id: "c", name: "Cy", hcp: 1 }];
  const s = season({ points: [10, 8, 6], participation: 1 });
  const events = [
    ev("e1", [res("a", 0), res("b", 1), res("c", 2)], { date: "2026-06-01" }),  // a10 b8 c6
    ev("e2", [res("b", 0), res("c", 1)], { date: "2026-06-08" }),               // b10 c8 (a DNP)
    ev("e3", [res("c", 0), res("a", 1), res("b", 2)], { date: "2026-06-15" }),  // c10 a8 b6
    ev("e4", [], { date: "2026-06-22" }),                                        // no results: not scored
  ];
  const fl = L.assignFlights(ms, s);
  const st = L.seasonStandings(s, events, ms, fl);
  ok(st.scoredEvents.length === 3, "events without counted results are not scored");
  const row = (id) => st.flights[0].rows.find((r) => r.memberId === id);
  ok(row("a").total === 18 && row("b").total === 24 && row("c").total === 24, `totals a18 b24 c24 (${row("a").total}/${row("b").total}/${row("c").total})`);
  ok(row("b").pos === "T1" && row("c").pos === "T1" && row("a").pos === "3", "equal totals share the position; next is 3rd");
  ok(row("a").played === 2, "played counts weeks with a counted result");
  const d1 = L.seasonStandings({ ...s, dropWorst: 1 }, events, ms, fl);
  const r1 = (id) => d1.flights[0].rows.find((r) => r.memberId === id);
  ok(r1("a").total === 18 && r1("a").perEvent.find((p) => p.eventId === "e2").dropped, "drop worst 1: Ann's missed week (0) is the one dropped");
  ok(r1("b").total === 18 && r1("b").droppedPoints === 6, `drop worst 1: Bo drops his 6 (total ${r1("b").total})`);
  ok(r1("c").total === 18 && r1("c").droppedPoints === 6, "drop worst 1: Cy drops his 6");
  ok(d1.flights[0].rows.every((r) => r.pos === "T1"), "after drops all three tie");
  const d9 = L.seasonStandings({ ...s, dropWorst: 9 }, events, ms, fl);
  ok(d9.flights[0].rows.every((r) => r.perEvent.filter((p) => !p.dropped).length === 1), "drop-worst never drops every week (keeps one)");
  const sub = L.seasonStandings({ ...s, subsCount: false }, [ev("e1", [res("a", 0), res("b", -3, { isSub: true })])], ms, fl);
  ok(sub.flights[0].rows.find((r) => r.memberId === "b").total === 0, "non-counting sub earns the member nothing");
  ok(L.seasonStandings(s, events.map((e) => ({ ...e, seasonId: "other" })), ms, fl).scoredEvents.length === 0, "other seasons' events are ignored");
}

// ---- event locks: a week is computed from its snapshot, not the current roster ----
{
  const sf = season({ flightMode: "bands", bands: [{ name: "A", max: 9.9 }, { name: "B", max: null }], points: [10, 8, 6] });
  const ms0 = [{ id: "a", name: "Ann", hcp: 5 }, { id: "b", name: "Bo", hcp: 8 }, { id: "c", name: "Cy", hcp: 15 }];
  const lock = L.takeLock(ms0, sf, "auto", 111);
  ok(lock.at === 111 && lock.members.a.hcp === 5 && lock.members.a.flight === "A" && lock.members.c.flight === "B", "takeLock snapshots index + flight per member");
  const e1 = ev("e1", [res("a", 1), res("b", 0), res("c", -2)], { lock });
  const before = L.eventLeaderboard(e1, sf, ms0, L.assignFlights(ms0, sf));
  // Roster edit AFTER the week: Bo's index rises to 14 (would move him to B), Cy removed, Ann renamed.
  const ms1 = [{ id: "a", name: "Ann Smith", hcp: 5 }, { id: "b", name: "Bo", hcp: 14 }];
  const after = L.eventLeaderboard(e1, sf, ms1, L.assignFlights(ms1, sf));
  const strip = (bs) => JSON.stringify(bs.map((b) => [b.flight, b.rows.map((r) => [r.memberId, r.pos, r.points])]));
  ok(strip(before) === strip(after), `roster edit after the week leaves its board unchanged (${strip(after)})`);
  ok(after[0].rows[0].memberId === "b" && after[0].rows[0].points === 10, "Bo still wins flight A (locked flight), not moved to B");
  ok(after[1].rows[0].memberId === "c" && after[1].rows[0].name === "Cy", "a member removed after the lock still shows on that week (locked name)");
  ok(after[0].rows.find((r) => r.memberId === "a").name === "Ann Smith", "names follow the current roster (identity, not scoring)");
  // the same week without a lock follows the current roster (backward compatible)
  const legacy = L.eventLeaderboard({ ...e1, lock: undefined }, sf, ms1, L.assignFlights(ms1, sf));
  ok(legacy.length === 2 && legacy[1].rows[0].memberId === "b" && !legacy.flatMap((b) => b.rows).some((r) => r.memberId === "c"), "no lock → current roster values (legacy behaviour)");
  // season standings: the locked week's contribution is unchanged by the edit
  const ss0 = L.seasonStandings(sf, [e1], ms0, L.assignFlights(ms0, sf)), ss1 = L.seasonStandings(sf, [e1], ms1, L.assignFlights(ms1, sf));
  const pts = (ss, id) => ss.flights.flatMap((f) => f.rows).find((r) => r.memberId === id).total;
  ok(pts(ss0, "b") === 10 && pts(ss1, "b") === 10 && pts(ss0, "a") === 8 && pts(ss1, "a") === 8, "season contribution of a locked week is unchanged by later roster edits");
  ok(ss1.flights.find((f) => f.flight === "B").rows.some((r) => r.memberId === "b"), "season table groups members by their CURRENT flight (points earned stay)");
  // a flight structure change (season rules) re-flights: locked flight not offered any more → current assignment
  const sNone = season({ points: [10, 8, 6] });
  ok(L.eventLeaderboard(e1, sNone, ms1, L.assignFlights(ms1, sNone)).length === 1, "season switched to one field: locked flights no longer offered → one board");
  // rescoreResult (re-lock) goes through golf.ts again from the stored card
  const st = round([{ id: "p1", name: "Ann", hcp: 0 }], { p1: card(Array(18).fill(5)) });
  const r = L.resultFromRound(st, "p1", { memberId: "a", playedBy: "Ann", isSub: false, hcpIndex: 12, eventHoles: 18, now: 5 });
  const rr = L.rescoreResult(r, 8, ev("e9", []));
  ok(rr.gross === 90 && rr.courseHcp === 8 && rr.toParNet === 10 && rr.submittedAt === 5 && rr.scores.join() === r.scores.join(), `rescore with index 8: gross 90, net +10, card + submit time kept (${rr.toParNet})`);
  ok(L.rescoreResult(r, 12, ev("e9", [])).toParNet === r.toParNet, "rescore with the same index reproduces the original result");
}

// ---- handicaps & flights options ----
{
  const bands = [{ name: "A", max: 9.9 }, { name: "B", max: null }];
  const sd = season({ flightMode: "bands", bands });
  ok(sd.hcpBasis === "day" && sd.flightBasis === "fixed", "defaults: index on the day of play, flights fixed for the season");
  const legacyS = { ...sd }; delete legacyS.hcpBasis; delete legacyS.flightBasis;
  ok(L.hcpBasisOf(legacyS) === "day" && L.flightBasisOf(legacyS) === "fixed", "an existing season without the fields behaves as the defaults");
  ok(season({ hcpBasis: "season", flightBasis: "weekly" }).hcpBasis === "season" && season({ hcpBasis: "x", flightBasis: "y" }).flightBasis === "fixed", "options parsed; unknown values fall back to the defaults");
  ok(L.flightBasisOf(season({ flightMode: "manual", bands, flightBasis: "weekly" })) === "fixed", "manual flights are always fixed (weekly option does not apply)");
  const ms = [{ id: "a", name: "Ann", hcp: 8 }, { id: "b", name: "Bo", hcp: 12 }];
  const w1 = { id: "w1", seasonId: "s1", date: "2026-06-01", holes: 18, course: null, subs: [], results: {} };
  w1.lock = L.takeLock(ms, sd, "auto", 1, [], w1);
  // Ann's index rises to 11 after week 1.
  const ms2 = [{ id: "a", name: "Ann", hcp: 11 }, { id: "b", name: "Bo", hcp: 12 }];
  const w2 = { ...w1, id: "w2", date: "2026-06-08", lock: null };
  // defaults: index on the day (11) but flight stays A (fixed: seeded from week 1's lock)
  const seeded = L.seedFlights(sd, ms2, [w1]);
  ok(seeded && seeded.a === "A" && seeded.b === "B", `fixed flights seeded from the first locked week (${JSON.stringify(seeded)})`);
  const sdF = { ...sd, flightOf: seeded };
  const l2 = L.takeLock(ms2, sdF, "auto", 2, [w1], w2);
  ok(l2.members.a.hcp === 11 && l2.members.a.flight === "A", "default: week 2 uses Ann's index that day (11) and she stays in flight A");
  ok(L.seedFlights(sdF, ms2, [w1]) === null, "nothing to seed once every member has a flight");
  ok(L.seedFlights(sd, ms2, []) === null, "no locked week yet → no fixed flights stored (flights follow each index during set-up)");
  ok(L.assignFlights(ms2, sd).a === "B", "…so before the first week, a changed index changes the flight");
  const late = L.seedFlights(sdF, [...ms2, { id: "c", name: "Cy", hcp: 3 }], [w1]);
  ok(late.c === "A" && late.a === "A", "a member who joins mid-season is flighted from their index");
  ok(L.assignFlights(ms2, { ...sdF, flightOf: { ...seeded, a: "B" } }).a === "B", "admin move (stored flight) is honoured");
  ok(L.reflightAll(sdF, ms2, [w1]).a === "B", "re-flight everyone uses current indexes");
  // weekly re-flighting
  const sw = { ...sdF, flightBasis: "weekly" };
  ok(L.takeLock(ms2, sw, "auto", 2, [w1], w2).members.a.flight === "B", "weekly: Ann re-flighted to B from her index that week (stored flights ignored)");
  // locked at season start
  const ss = { ...sd, hcpBasis: "season" };
  const l2s = L.takeLock(ms2, ss, "auto", 2, [w1], w2);
  ok(l2s.members.a.hcp === 8 && l2s.members.a.flight === "A", "season start: week 2 uses Ann's week-1 index (8)");
  ok(L.takeLock(ms2, ss, "admin", 3, [w1], w1).members.a.hcp === 11, "season start: re-locking the FIRST week refreshes from the roster (11)");
  ok(L.takeLock(ms2, { ...ss, flightBasis: "weekly" }, "auto", 2, [w1], w2).members.a.flight === "A", "season start + weekly flights: flight follows the season index, so it holds");
  const lateM = [...ms2, { id: "c", name: "Cy", hcp: 20 }];
  ok(L.seasonIndexes(ss, [w1], lateM, w2).c === 20, "season start: a member with no earlier locked week plays off their current index");
  const w3 = { ...w1, id: "w3", date: "2026-06-15", lock: null };
  w2.lock = L.takeLock(lateM, ss, "auto", 2, [w1], w2);
  ok(L.seasonIndexes(ss, [w1, w2], [{ id: "c", name: "Cy", hcp: 25 }], w3).c === 20, "…and keeps the index of their first locked week after that");
  ok(L.seasonIndexes(sd, [w1, w2], ms2, w3).a === 11, "day of play: the current index, whatever earlier weeks locked");
}

// ---- validation ----
{
  ok(L.cleanSeason({ name: "", start: "2026-01-01", end: "2026-02-01" }, "x").error, "season needs a name");
  ok(L.cleanSeason({ name: "S", start: "2026-03-01", end: "2026-02-01" }, "x").error, "season end before start rejected");
  ok(L.cleanSeason({ name: "S", start: "2026-03-01", end: "2026-04-01", flightMode: "bands", bands: [{ name: "A", max: 5 }, { name: "a", max: 9 }] }, "x").error, "duplicate flight names rejected");
  const ok1 = L.cleanSeason({ name: "S", start: "2026-03-01", end: "2026-04-01", format: "bogus", points: ["10", "x", -1, 5], dropWorst: 99 }, "x");
  ok(ok1.format === "net" && ok1.points.join(",") === "10,5" && ok1.dropWorst === 20, "season fields are sanitised");
  ok(L.cleanHcp("12.34") === 12.3 && L.cleanHcp("") === null && L.cleanHcp(99) === null, "handicap index sanitised");
  const c = L.cleanCourse({ name: "X", holeNums: [1, 2, 3], pars: [4, 9, 3], si: [1, 2, 99] });
  ok(c.pars.join() === "4,,3" && c.si[2] === null, "course pars/SI out of range become null (never fabricated)");
}

console.log(`P4 league core: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
