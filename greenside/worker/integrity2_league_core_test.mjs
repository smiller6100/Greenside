// Integrity 2 (leagues) — PURE unit tests: identity rules (names never establish attribution), proof rules, legacy
// correction, stored-card eligibility, mandatory revisions, and match play on the ONE shared engine
// (cup.ts computeMatch + matchStatus.ts) with handicap allowances and two-man better ball.
// Run: node worker/integrity2_league_core_test.mjs
import { build } from "esbuild";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { tmpdir } from "os";
const here = dirname(fileURLToPath(import.meta.url));
const out = join(tmpdir(), `integrity2_${process.pid}.mjs`);
await build({ stdin: { contents: `export * from "./src/lib/leagueCore.ts"; export * as M from "./src/lib/leagueMatch.ts"; export * as C from "./src/lib/cup.ts"; export * as S from "./src/lib/matchStatus.ts";`, resolveDir: join(here, ".."), loader: "ts" }, bundle: true, format: "esm", outfile: out, logLevel: "silent" });
const L = await import(out); const { M, C, S } = L;
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : (fail++, console.log("FAIL:", m)); };

const members = [{ id: "a", name: "Ann" }, { id: "b", name: "Bo" }, { id: "c", name: "Cy" }];
const players = [{ id: "p1", name: "Ann" }, { id: "p2", name: "Bo" }, { id: "p3", name: "Cy" }, { id: "p4", name: "Zed" }];
const own = (r, mid) => r.assocs.find((x) => x.memberId === mid);

// ---- 1. names never establish official attribution ----
{
  const r = L.associate({ players, members, subs: [], me: { admin: false, memberId: "a" } });
  ok(!own(r, "a").official && own(r, "a").reason === "unverified" && own(r, "a").method === null, "same name, no credential -> pending 'unverified' (never official)");
  ok(r.assocs.filter((x) => x.official).length === 0, "nothing in a name-only submission is official");
  const k = L.associate({ players, members, subs: [], me: { admin: false, memberId: "a" }, asPlayerId: "p1", proof: { playerId: "p1", method: "player-key" } });
  ok(own(k, "a").official && own(k, "a").method === "player-key", "per-player key for my own named player -> official");
  const wrongP = L.associate({ players, members, subs: [], me: { admin: false, memberId: "a" }, asPlayerId: "p1", proof: { playerId: "p2", method: "player-key" } });
  ok(!own(wrongP, "a").official, "a proof for a DIFFERENT player than the declared one proves nothing");
  const steal = L.associate({ players, members, subs: [], me: { admin: false, memberId: "a" }, asPlayerId: "p3", proof: { playerId: "p3", method: "player-key" } });
  ok(!own(steal, "a").official && own(steal, "a").reason === "name_differs", "a scorekeeper's key for ANOTHER member's named player can't make it my card");
  const subSteal = L.associate({ players: [...players, { id: "p5", name: "Sid" }], members, subs: [{ memberId: "c", name: "Sid", hcp: 3, id: "g" }], me: { admin: false, memberId: "a" }, asPlayerId: "p5", proof: { playerId: "p5", method: "player-key" } });
  ok(!own(subSteal, "a").official, "…nor this week's substitute's card");
  const nick = L.associate({ players, members, subs: [], me: { admin: false, memberId: "a" }, asPlayerId: "p4", proof: { playerId: "p4", method: "player-key" } });
  ok(own(nick, "a").official, "a key for a player whose name matches no other golfer (nickname) -> official");
  const hostSame = L.associate({ players, members, subs: [], me: { admin: false, memberId: "a" }, asPlayerId: "p1", proof: { playerId: "p1", method: "round-host" } });
  const hostOther = L.associate({ players, members, subs: [], me: { admin: false, memberId: "a" }, asPlayerId: "p4", proof: { playerId: "p4", method: "round-host" } });
  ok(own(hostSame, "a").official && own(hostSame, "a").method === "round-host" && !own(hostOther, "a").official, "host token: official only for the member's own named player");
  const acct = L.associate({ players, members, subs: [], me: { admin: false, memberId: "a" }, asPlayerId: "p4", proof: { playerId: "p4", method: "account" } });
  ok(own(acct, "a").official && own(acct, "a").method === "account", "verified account association -> official (League DO checks the account is this member's)");
  ok(!L.proofEstablishes({ playerId: "p1", method: "made-up" }, players[0], members[0], []), "unknown proof methods establish nothing");
  ok(!L.proofEstablishes(null, players[0], members[0], []), "no proof establishes nothing");
}
// ---- 2. conflicting identities ----
{
  const t = L.associate({ players, members, subs: [], me: { admin: false, memberId: "a" }, asPlayerId: "p1", proof: { playerId: "p1", method: "player-key" }, taken: { p1: "b" } });
  ok(t.selfError === "player_taken", "a player already verified for another member can't be taken even with a key");
  const amb = L.associate({ players: [{ id: "x", name: "Ann" }, { id: "y", name: "ann" }], members, subs: [], me: { admin: false, memberId: "a" } });
  ok(amb.selfError === "ambiguous_self", "two players with my name -> ambiguous, nothing filed");
  const adm = L.associate({ players, members, subs: [], me: { admin: true, memberId: null }, assign: { p1: "m:a", p2: "m:a" } });
  ok(adm.assocs.length === 1, "admin can't assign two round players to one member");
  const adm2 = L.associate({ players, members, subs: [], me: { admin: true, memberId: null }, assign: { p1: "m:b" }, taken: { p1: "a" } });
  ok(adm2.assocs.length === 0 && adm2.conflicts[0].reason === "already_associated", "admin assignment never silently re-points a verified association");
}
// ---- 3. legacy correction ----
{
  const legacy = { roundCode: "R1", playedBy: "Ann", playerId: undefined };
  ok(L.isCorrection(legacy, "R1", { playerId: "p1", playedBy: "Ann", official: false }), "legacy card (no playerId): same golfer name in the same round -> correction");
  ok(!L.isCorrection(legacy, "R1", { playerId: "p4", playedBy: "Zed", official: false }), "legacy card: another player's (unverified) scores are never swapped in");
  ok(L.isCorrection(legacy, "R1", { playerId: "p4", playedBy: "Zed", official: true }), "legacy card: a verified association may correct it");
  ok(!L.isCorrection(legacy, "R2", { playerId: "p1", playedBy: "Ann", official: true }), "a different round is never a correction");
  ok(L.isCorrection({ roundCode: "R1", playedBy: "Ann", playerId: "p1" }, "R1", { playerId: "p1", playedBy: "Ann", official: false }) && !L.isCorrection({ roundCode: "R1", playedBy: "Ann", playerId: "p1" }, "R1", { playerId: "p2", playedBy: "Ann", official: true }), "identified card: only the same round player corrects it");
}
// ---- 4. stored-card eligibility (event edits) + revisions ----
{
  const nums = Array.from({ length: 18 }, (_, i) => i + 1), pars = nums.map(() => 4);
  const card = { playedBy: "Ann", holeNums: nums, pars, holes: 18, teeName: "Blue" };
  ok(L.storedCardEligible(card, { holes: 18, course: null }) === null, "card fits an 18-hole week with no course");
  ok(/holes/.test(L.storedCardEligible(card, { holes: 9, course: null })), "changing the week to 9 holes is refused for an 18-hole card");
  ok(/different holes/.test(L.storedCardEligible({ ...card, holeNums: nums.slice(9), pars: pars.slice(9), holes: 9 }, { holes: 9, course: { holeNums: nums.slice(0, 9), pars: pars.slice(0, 9) } })), "a back-nine card can't sit under a front-nine week");
  ok(/pars/.test(L.storedCardEligible(card, { holes: 18, course: { holeNums: nums, pars: [5, ...pars.slice(1)] } })), "a course with different pars is refused");
  ok(/tees/.test(L.storedCardEligible(card, { holes: 18, course: { holeNums: nums, pars, teeName: "White" } })) && L.storedCardEligible({ ...card, elig: ["tee"] }, { holes: 18, course: { holeNums: nums, pars, teeName: "White" } }) === null, "tee mismatch refused unless the card was knowingly overridden");
  ok(L.revCheck({ rev: 3 }, undefined, true)?.error === "rev_required" && L.revCheck({ rev: 3 }, undefined, false) === null && L.revCheck({ rev: 3 }, 3, true) === null && L.revCheck({ rev: 3 }, 2, true).error === "stale", "ifRev: required for the current client, optional for old clients, stale detected");
}
// ---- 5. conflicts from the authoritative round ----
{
  const ev = { id: "e", seasonId: "s", date: "2026-07-01", holes: 18, course: null, subs: [], results: {} };
  const st = { env: "prod", course: Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1 })), players: [{ id: "p", name: "Bo" }], scores: { p: { 1: 4 } }, createdAt: Date.parse("2026-07-01T18:00:00Z") };
  ok(L.checkEligibility(st, ev, { env: "prod", tz: "UTC" }).ok, "no conflicts -> eligible");
  const c = L.checkEligibility({ ...st, conflicts: [{ playerId: "p", hole: 7 }] }, ev, { env: "prod", tz: "UTC" });
  ok(!c.ok && c.error === "score_conflict" && /Bo, hole 7/.test(c.message), `unresolved conflict refused and named (${c.message})`);
}
// ---- 6. match play: one engine ----
{
  const SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
  const nums = SI.map((_, i) => i + 1);
  const mk = (scores, ch) => ({ holeNums: nums, sis: SI, scores, courseHcp: ch });
  // Agreement with the shared engine on random gross matches (no strokes): status words identical to the Cup's.
  let agree = 0, N = 300; let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let t = 0; t < N; t++) {
    const thru = 1 + Math.floor(rnd() * 18);
    const ga = nums.map((_, i) => (i < thru ? 3 + Math.floor(rnd() * 3) : null)), gb = nums.map((_, i) => (i < thru ? 3 + Math.floor(rnd() * 3) : null));
    const o = M.playMatch(mk(ga, 0), mk(gb, 0));
    const eng = C.computeMatch({ format: "singles", method: "gross", sideA: [{ id: "x", hcp: 0 }], sideB: [{ id: "y", hcp: 0 }], gross: { x: ga, y: gb }, course: { pars: nums.map(() => 4), sis: SI } });
    const ms = S.matchStatus(eng);
    const want = ms.phase === "final" ? ms.score : `${ms.score} thru ${ms.thru}${ms.dormie ? " · Dormie" : ""}`;
    if (o.text === want && o.wonA === eng.holeResults.filter((r) => r === "A").length) agree++;
  }
  ok(agree === N, `league text + holes won identical to the shared engine on ${N} random matches (${agree})`);
  const dorm = M.playMatch(mk([3, 3, ...Array(16).fill(4), null].slice(0, 18).map((v, i) => (i < 16 ? v : null)), 0), mk([...Array(16).fill(4), null, null], 0));
  ok(dorm.text === "2 UP thru 16 · Dormie", `dormie wording from matchStatus (${dorm.text})`);
  // Allowance
  ok(JSON.stringify(M.matchStrokes(12, 4)) === JSON.stringify({ a: 8, b: 0 }), "100%: full difference");
  ok(JSON.stringify(M.matchStrokes(20, 10, 90)) === JSON.stringify({ a: 9, b: 0 }) && JSON.stringify(M.matchStrokes(20, 10, 85)) === JSON.stringify({ a: 8, b: 0 }), "90% / 85% allowance applied to each handicap, low plays off zero");
  const flat4 = Array(18).fill(4), flat5 = Array(18).fill(5);
  const full = M.playMatch(mk(flat5, 18), mk(flat4, 0)), part = M.playMatch(mk(flat5, 18), mk(flat4, 0), undefined, { allowance: 50 });
  ok(full.winner === "H" && part.winner === "B", "allowance changes the result (18 strokes halve every hole at 100%; at 50% the scratch golfer wins)");
  ok(M.cleanAllowance(90, "singles") === 90 && M.cleanAllowance(30, "singles") === 100 && M.cleanAllowance(undefined, "fourball") === 90, "allowance validated; defaults 100 singles / 90 better ball");
  // Better ball
  const a1 = [3, ...Array(17).fill(5)], a2 = [5, 3, ...Array(16).fill(5)], b1 = Array(18).fill(4), b2 = Array(18).fill(6);
  const fb = M.playSides([mk(a1, 0), mk(a2, 0)], [mk(b1, 0), mk(b2, 0)]);
  ok(fb.status === "final" && fb.wonA === 2 && fb.wonB === 16 && fb.winner === "B", `better ball uses each side's better ball per hole (${fb.wonA}-${fb.wonB} ${fb.text})`);
  const fbP = M.playSides([mk(a1, 0), null], [mk(b1, 0), mk(b2, 0)]);
  ok(fbP.status === "pending", "better ball waits for every partner's card");
  const fbS = M.playSides([mk(flat5, 10), mk(flat5, 12)], [mk(flat5, 2), mk(flat5, 4)], undefined, { allowance: 90 });
  ok(fbS.holes.reduce((s, h) => s + h.popsA, 0) > 0 && fbS.holes.reduce((s, h) => s + h.popsB, 0) > 0, "better ball strokes off the lowest golfer in the match (both sides receive)");
  ok(JSON.stringify(M.autoPairs(["1", "2", "3", "4", "5"], "fourball")) === JSON.stringify([{ a: "1", a2: "4", b: "2", b2: "3" }]), "auto pairs for better ball: 1+4 v 2+3");
  const allowed = new Set(["w", "x", "y", "z", "q"]);
  ok(M.cleanPairings([{ a: "w", a2: "x", b: "y", b2: "z" }], allowed, "fourball").length === 1, "valid better-ball pairing");
  ok(M.cleanPairings([{ a: "w", a2: "x", b: "y" }], allowed, "fourball").error && M.cleanPairings([{ a: "w", a2: "w", b: "y", b2: "z" }], allowed, "fourball").error && M.cleanPairings([{ a: "w", a2: "x", b: "y", b2: "z" }], allowed, "singles").error, "better-ball pairings validated (4 distinct golfers; partners only in better ball)");
  // League board: both partners receive their side's points
  const season = { id: "s", format: "match", points: [10], participation: 0, dropWorst: 0, flightMode: "none", bands: [], subsCount: true, matchFormat: "fourball", matchAllowance: 90, matchPoints: { hole: 1, match: 2 } };
  const res = (id, sc) => ({ memberId: id, playedBy: id, isSub: false, holeNums: nums, sis: SI, scores: sc, courseHcp: 0, complete: true, thru: 18, holes: 18, gross: 0, net: 0 });
  const ev = { id: "e", seasonId: "s", date: "2026-07-01", holes: 18, course: null, subs: [], results: { a: res("a", a1), b: res("b", a2), c: res("c", b1), d: res("d", b2) }, pairings: [{ a: "a", a2: "b", b: "c", b2: "d" }] };
  const ms4 = [{ id: "a", name: "Al" }, { id: "b", name: "Bea" }, { id: "c", name: "Cal" }, { id: "d", name: "Dot" }];
  const board = L.eventLeaderboard(ev, season, ms4, {});
  const rows = Object.fromEntries(board[0].rows.map((r) => [r.memberId, r]));
  ok(rows.c.points === rows.d.points && rows.c.points === 18 && rows.a.points === 2 && rows.a.note === "vs Cal & Dot", `better-ball points shared by partners (${JSON.stringify(board[0].rows.map((r) => [r.memberId, r.points]))})`);
  ok(L.rulesOf(season).matchAllowance === 90 && L.rulesOf(season).matchFormat === "fourball", "finalizing freezes the match format + allowance");
  const evOld = { ...ev, finalizedAt: 1, final: { at: 1, by: "admin", rules: { format: "match", points: [10], participation: 0, subsCount: true, flightMode: "none", bands: [], matchPoints: { hole: 1, match: 2 } } } };
  const mOld = L.eventMatches(evOld, season);
  ok(mOld.length === 1 && mOld[0].outcome.status === "final", "a week finalized before allowances existed still scores (at 100%)");
  const cs = L.cleanSeason({ name: "S", start: "2026-01-01", end: "2026-12-31", format: "match", matchFormat: "fourball" }, "s");
  ok(cs.matchFormat === "fourball" && cs.matchAllowance === 90, "season defaults: better ball at 90%");
}
console.log(`Integrity2 league (pure): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
