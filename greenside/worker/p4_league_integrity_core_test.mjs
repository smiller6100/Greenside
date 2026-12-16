// P4 leagues — unit tests for the PURE integrity layer (src/lib/leagueCore.ts + src/lib/leagueMatch.ts):
// associate (verified associations; names only suggest), lifecycleCheck/revCheck, checkEligibility (incl. score
// sanity, conflicts, time zones), courseHandicapInfo (WHS 18 + 9, implausible values), frozen rules for finalized
// weeks, former members in standings, and match-play scoring (strokes, holes, close-out, points, forfeit, pairings).
// Run: node worker/p4_league_integrity_core_test.mjs
import { build } from "esbuild";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { tmpdir } from "os";
const here = dirname(fileURLToPath(import.meta.url));
const out = join(tmpdir(), `leagueint_${process.pid}.mjs`);
await build({ stdin: { contents: `export * from "./src/lib/leagueCore.ts"; export * as M from "./src/lib/leagueMatch.ts";`, resolveDir: join(here, ".."), loader: "ts" }, bundle: true, format: "esm", outfile: out, logLevel: "silent" });
const L = await import(out); const M = L.M;
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : (fail++, console.log("FAIL:", m)); };

const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const course18 = PARS.map((par, i) => ({ num: i + 1, par, si: SI[i] }));
const members = [{ id: "a", name: "Ann" }, { id: "b", name: "Bo" }, { id: "c", name: "Cy" }];
const players = [{ id: "p1", name: "ann" }, { id: "p2", name: "Bo" }, { id: "p3", name: "Sid" }, { id: "p4", name: "Zed" }];

// ---- associate ----
{
  const r = L.associate({ players, members, subs: [{ memberId: "c", name: "Sid", hcp: 5, id: "g1" }], me: { admin: false, memberId: "a" } });
  const by = Object.fromEntries(r.assocs.map((x) => [x.playerId, x]));
  ok(!by.p1.official && by.p1.reason === "unverified" && by.p1.memberId === "a", "own card by name + league credential alone is NOT official (pending: unverified)");
  ok(!by.p2.official && by.p2.reason === "teammate", "a teammate matched by name is only a suggestion");
  ok(by.p3.isSub && !by.p3.official && by.p3.memberId === "c" && by.p3.subId === "g1" && by.p3.playedBy === "Sid", "a substitute keeps their identity (subId) and is pending");
  ok(r.unmatched.includes("Zed"), "unknown players are unmatched");
  const pk = L.associate({ players, members, subs: [], me: { admin: false, memberId: "a" }, asPlayerId: "p4", proof: { playerId: "p4", method: "player-key" } });
  ok(pk.assocs.find((x) => x.memberId === "a").playerId === "p4" && pk.assocs.find((x) => x.memberId === "a").official, "a per-player key makes a declared player official even with a different name");
  const host = L.associate({ players, members, subs: [], me: { admin: false, memberId: "a" }, asPlayerId: "p4", proof: { playerId: "p4", method: "round-host" } });
  ok(!host.assocs.find((x) => x.memberId === "a").official, "a host token alone doesn't make a differently-named player yours");
  const nd = L.associate({ players, members, subs: [], me: { admin: false, memberId: "a" }, asPlayerId: "p4" });
  ok(nd.assocs.find((x) => x.memberId === "a").reason === "name_differs", "declared player with another name and no proof → name_differs (admin confirms)");
  const tk = L.associate({ players, members, subs: [], me: { admin: false, memberId: "a" }, taken: { p1: "b" } });
  ok(tk.selfError === "player_taken", "a name match never overrides a verified association with another member");
  const tk2 = L.associate({ players, members, subs: [], me: { admin: false, memberId: "c" }, taken: { p2: "a" } });
  ok(tk2.conflicts.some((c) => c.name === "Bo") && !tk2.assocs.some((x) => x.playerId === "p2"), "a suggestion for an already-associated player is a conflict, not a reassignment");
  ok(L.associate({ players, members, subs: [], me: { admin: false, memberId: "b" }, asPlayerId: null }).assocs.find((x) => x.memberId === "b").reason === "unverified", "unique name → own card is suggested, never official without a credential");
  ok(L.associate({ players: [{ id: "x", name: "Bo" }, { id: "y", name: "bo" }], members, subs: [], me: { admin: false, memberId: "b" } }).selfError === "ambiguous_self", "two players with my name → ambiguous");
  ok(L.associate({ players, members, subs: [], me: { admin: false, memberId: "c" } }).selfError === "not_in_round", "not in the round → not_in_round");
  const adm = L.associate({ players, members, subs: [{ memberId: "c", name: "Sid", hcp: 5, id: "g1" }], me: { admin: true, memberId: null }, assign: { p4: "m:b", p3: "s:c", p2: "m:zz" } });
  ok(adm.assocs.length === 2 && adm.assocs.every((x) => x.official && x.method === "admin") && adm.assocs.find((x) => x.playerId === "p4").memberId === "b", "admin assignment is explicit and official; unknown targets ignored");
  ok(L.associate({ players, members, subs: [], me: { admin: true, memberId: null } }).assocs.every((x) => !x.official && x.reason === "suggested"), "an admin submission without assignment only suggests");
}
// ---- lifecycle + revisions ----
{
  const ev = { finalizedAt: 1, rev: 4 };
  for (const op of ["submit", "confirm", "sub.set", "sub.clear", "result.remove", "result.confirm", "event.relock", "event.delete", "event.save", "pairings.set"]) ok(L.lifecycleCheck(ev, op)?.error === "finalized", `finalized week refuses ${op}`);
  ok(L.lifecycleCheck(ev, "event.reopen") === null && L.lifecycleCheck({}, "event.reopen").error === "not_final", "only reopen applies to a final week");
  ok(L.revCheck(ev, 4) === null && L.revCheck(ev, undefined) === null && L.revCheck(ev, 3).error === "stale" && L.revCheck({}, 0) === null, "revision check (If-Match)");
}
// ---- eligibility ----
{
  const ev = { id: "e", seasonId: "s", date: "2026-07-01", holes: 18, course: null, subs: [], results: {} };
  const st = (o = {}) => ({ env: "prod", course: course18, players: [], scores: { p: { 1: 4 } }, createdAt: Date.parse("2026-07-01T23:30:00Z"), ...o });
  ok(L.checkEligibility(st(), ev, { env: "prod", tz: "America/Chicago" }).ok, "6:30 pm Chicago on the event date is eligible");
  ok(L.checkEligibility(st({ createdAt: Date.parse("2026-07-02T04:30:00Z") }), ev, { env: "prod", tz: "America/Chicago" }).ok, "04:30 UTC next day is still July 1 (11:30 pm) in Chicago");
  ok(L.checkEligibility(st({ createdAt: Date.parse("2026-07-02T04:30:00Z") }), ev, { env: "prod", tz: "Europe/London" }).error === "date_mismatch", "…but not in London");
  ok(L.checkEligibility(st({ createdAt: Date.parse("2026-07-03T12:00:00Z") }), ev, { env: "prod" }).error === "date_mismatch", "no league zone: two days later is out of every zone");
  ok(L.checkEligibility(st({ createdAt: Date.parse("2026-07-03T12:00:00Z") }), ev, { env: "prod" }, ["date"]).overridden[0] === "date", "date override is reported");
  ok(L.checkEligibility(st({ scores: { p: { 1: 0 } } }), ev, { env: "prod" }).error === "bad_scores", "a zero score is refused");
  ok(L.checkEligibility(st({ scores: { p: { 1: 3.5 } } }), ev, { env: "prod" }).error === "bad_scores", "a fractional score is refused");
  ok(L.checkEligibility(st({ conflicts: [{ cell: "x" }] }), ev, { env: "prod" }).error === "score_conflict", "an unresolved score conflict is refused");
  ok(L.checkEligibility(st({ teamScores: { g1: { 1: 4 } } }), ev, { env: "prod" }).error === "shared_ball", "team (shared-ball) scores are refused");
  ok(L.checkEligibility(st({ env: "test" }), ev, { env: "prod" }).error === "env_mismatch", "test round vs prod league");
  ok(L.checkEligibility(st(), ev, { env: "test" }).error === "env_mismatch", "prod round vs test league");
  ok(L.validTz("Not/AZone") === null && L.validTz("America/New_York") === "America/New_York", "time zones validated through Intl");
}
// ---- handicaps ----
{
  ok(L.courseHandicapInfo(10, { rating: 72.3, slope: 131 }, PARS).method === "whs18", "18-hole rating → WHS");
  const nine = PARS.slice(0, 9); const par9 = nine.reduce((a, b) => a + b, 0);
  const c9 = L.courseHandicapInfo(10, { rating: 35.6, slope: 128 }, nine);
  ok(c9.method === "whs9" && c9.ch === Math.round(2 * (5 * 128 / 113 + (35.6 - par9))), `9-hole rating over a nine → WHS 9-hole formula on the 18-hole allocation scale (${c9.ch})`);
  ok(L.courseHandicapInfo(10, { rating: 72.3, slope: 131 }, nine).method === "index", "an 18-hole rating is never applied to a nine");
  ok(L.cleanCourse({ name: "X", holeNums: [1], rating: 99, slope: 20 }).rating === null && L.cleanCourse({ name: "X", holeNums: [1], rating: 99, slope: 20 }).slope === null, "implausible rating/slope are dropped");
  const st = { code: "R", course: course18, players: [{ id: "p", name: "Ann", hcp: 9 }], scores: { p: Object.fromEntries(course18.map((h) => [h.num, h.par])) }, formats: { net: true }, handicapMode: "perHole" };
  ok(L.resultFromRound(st, "p", { memberId: "a", playedBy: "Ann", isSub: false, hcpIndex: 10, eventHoles: 18, hcpSource: "league" }).hcpStatus === "league", "admin-entered index → league");
  ok(L.resultFromRound(st, "p", { memberId: "a", playedBy: "Ann", isSub: false, hcpIndex: 10, eventHoles: 18, hcpSource: "gs2" }).hcpStatus === "estimated", "GS2 self-reported index → estimated");
  const pr = L.resultFromRound(st, "p", { memberId: "a", playedBy: "Ann", isSub: false, hcpIndex: null, eventHoles: 18 });
  ok(pr.hcpStatus === "provisional" && pr.chMethod === "card" && pr.courseHcp === 9, "no index → card handicap, provisional");
}
// ---- frozen rules + former members ----
{
  const season = L.cleanSeason({ name: "S", start: "2026-01-01", end: "2026-12-31", format: "net", points: [10, 5], participation: 1 }, "s");
  const card = (id, toParNet, gross) => ({ memberId: id, playedBy: id, isSub: false, complete: true, toParNet, toParGross: gross - 72, stableford: 36, gross, net: gross, thru: 18, holes: 18 });
  const ev = { id: "e", seasonId: "s", date: "2026-07-01", holes: 18, subs: [], results: { a: card("a", -2, 80), b: card("b", 0, 74) }, finalizedAt: 5, final: { at: 5, by: "admin", rules: L.rulesOf(season) } };
  const ms = [{ id: "a", name: "Ann", hcp: 10 }, { id: "b", name: "Bo", hcp: 2 }];
  const before = JSON.stringify(L.eventLeaderboard(ev, season, ms, {}));
  const changed = { ...season, format: "gross", points: [1, 100] };
  ok(JSON.stringify(L.eventLeaderboard(ev, changed, ms, {})) === before, "a finalized week is scored by its frozen rules, not the edited season");
  ok(L.eventLeaderboard({ ...ev, finalizedAt: null, final: null }, changed, ms, {})[0].rows[0].memberId === "b", "an open week follows the season (gross: Bo wins)");
  const st = L.seasonStandings(season, [ev], [...ms, { id: "c", name: "Cy", hcp: 5, removedAt: 9 }, { id: "a2", name: "Old", hcp: 1, removedAt: 9 }], {});
  ok(!st.flights[0].rows.some((r) => r.name === "Old" || r.name === "Cy"), "a former member who never played drops off the standings");
  const st2 = L.seasonStandings(season, [ev], [{ ...ms[0], removedAt: 9 }, ms[1]], {});
  ok(st2.flights[0].rows.find((r) => r.memberId === "a").total === 10 && st2.flights[0].rows.find((r) => r.memberId === "a").former, "a former member who played keeps their points (marked former)");
}
// ---- match play ----
{
  const mk = (scores, ch) => ({ holeNums: course18.map((h) => h.num), sis: SI, scores, courseHcp: ch });
  ok(JSON.stringify(M.matchStrokes(12, 4)) === JSON.stringify({ a: 8, b: 0 }) && JSON.stringify(M.matchStrokes(3, 9)) === JSON.stringify({ a: 0, b: 6 }), "higher handicap receives the full difference");
  const even = M.playMatch(mk(Array(18).fill(4), 0), mk(Array(18).fill(4), 0));
  ok(even.status === "final" && even.winner === "H" && even.text === "Halved" && even.pointsA === 10 && even.pointsB === 10, "all square: 18 halves (9 pts each) + split match points");
  const a = Array(18).fill(4), b = Array(18).fill(5);
  const big = M.playMatch(mk(a, 0), mk(b, 0));
  ok(big.closedAt === 10 && big.text === "10&8" && big.pointsA === 20 && big.pointsB === 0, `close-out at 10&8 (shared wording); every hole still counts for hole points (${big.text} ${big.pointsA})`);
  const one = M.playMatch(mk([3, ...Array(17).fill(4)], 0), mk(Array(18).fill(4), 0));
  ok(one.text === "1 UP" && one.winner === "A", "won on the last hole → 1 UP");
  const prog = M.playMatch(mk([3, 4, 4, null, ...Array(14).fill(null)], 0), mk([4, 4, 4, 4, ...Array(14).fill(null)], 0));
  ok(prog.status === "in_progress" && prog.text === "1 UP thru 3" && prog.pointsA === 0, "in progress: no points yet");
  ok(M.playMatch(mk(a, 0), null, undefined, { finalized: true }).status === "forfeit" && M.playMatch(mk(a, 0), null, undefined, { finalized: true }).pointsA === 2, "final week, one card → forfeit");
  ok(M.playMatch(mk(a, 0), null).status === "pending", "open week, one card → pending");
  ok(M.playMatch(mk(a, 0), { ...mk(a, 0), holeNums: course18.map((h) => h.num + 1) }).status === "mismatch", "different holes → mismatch (no points)");
  const pts = M.playMatch(mk(a, 0), mk(b, 0), { hole: 0.5, match: 3 });
  ok(pts.pointsA === 12, "custom points (0.5 per hole + 3 for the match)");
  ok(M.autoPairs(["1", "2", "3", "4", "5"]).length === 2, "auto pairs 1v2, 3v4; odd one out");
  const allowed = new Set(["x", "y", "z"]);
  ok(M.cleanPairings([{ a: "x", b: "y" }], allowed).length === 1 && M.cleanPairings([{ a: "x", b: "q" }], allowed).error && M.cleanPairings([{ a: "x", b: "y" }, { a: "y", b: "z" }], allowed).error, "pairings validated");
}
console.log(`P4 league integrity (pure): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
