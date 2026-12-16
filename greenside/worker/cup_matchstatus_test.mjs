// Ryder Cup match-status language + board model (src/lib/matchStatus.ts, src/lib/cupState.ts).
// Pure unit tests: AS / n UP / n DOWN / thru / dormie / won 3&2 / won 1 UP / lost / halved, Nassau
// front-back-overall, for Singles, Four-Ball (better ball), Foursomes (alternate shot) and Scramble;
// never stroke totals; Cup standing (confirmed vs projected, to win / to retain, clinch, holder);
// session progress; the golfer's next action; commissioner setup steps.
// Run: node worker/cup_matchstatus_test.mjs
import { build } from "esbuild";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { tmpdir } from "os";
const here = dirname(fileURLToPath(import.meta.url));
const out = join(tmpdir(), `cupstate_${process.pid}.mjs`);
await build({ stdin: { contents: `export * from "./src/lib/matchStatus.ts"; export * from "./src/lib/cupState.ts"; export { computeMatch } from "./src/lib/cup.ts";`, resolveDir: join(here, ".."), loader: "ts" }, bundle: true, format: "esm", outfile: out, logLevel: "silent" });
const L = await import(out);
const { computeMatch, matchStatus, fromSide, withTeam, formatPoints, formatInfo, cupStanding, sessionSummaries, currentSessionId, nextAction, setupSteps, matchResultFor } = L;

let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : (fail++, console.log("  FAIL:", m)); };

const pars = [4, 5, 4, 3, 4, 4, 5, 3, 4, 4, 4, 5, 3, 4, 4, 3, 5, 4];
const sis = [7, 3, 11, 1, 15, 5, 17, 13, 9, 8, 4, 12, 2, 16, 6, 18, 14, 10];
const course = { pars, sis };
const fill = (arr, n = 18) => { const a = new Array(n).fill(null); arr.forEach((v, i) => (a[i] = v)); return a; };
const singles = (ga, gb, extra = {}) => computeMatch({ format: "singles", method: "gross", sideA: [{ id: "a", hcp: 0 }], sideB: [{ id: "b", hcp: 0 }], gross: { a: fill(ga), b: fill(gb) }, course, ...extra });
const team = (s) => (s === "A" ? "USA" : "Europe");

// ---- not started ----
{ const st = matchStatus(singles([], [])); ok(st.phase === "upcoming" && st.score === "—" && st.detail === "Not started", "not started: '—' / Not started"); ok(fromSide(st, "A").tone === "idle", "not started: idle tone"); }
// ---- AS ----
{ const st = matchStatus(singles([4, 5], [4, 5])); ok(st.phase === "live" && st.score === "AS" && st.detail === "thru 2" && !st.leader, "AS thru 2"); ok(withTeam(st, team) === "All square", "AS reads 'All square' with teams"); ok(fromSide(st, "B").text === "AS", "AS from either side"); }
// ---- 2 UP / 2 DOWN thru 7 ----
{
  const st = matchStatus(singles([3, 4, 4, 3, 4, 4, 5], [4, 5, 4, 3, 4, 4, 5]));
  ok(st.score === "2 UP" && st.leader === "A" && st.thru === 7 && st.remaining === 11 && st.detail === "thru 7", "2 UP thru 7, 11 to play");
  ok(fromSide(st, "A").text === "2 UP" && fromSide(st, "A").tone === "up", "perspective A: 2 UP");
  ok(fromSide(st, "B").text === "2 DOWN" && fromSide(st, "B").tone === "down", "perspective B: 2 DOWN");
  ok(withTeam(st, team) === "USA 2 UP", "board wording: 'USA 2 UP'");
}
// ---- dormie ----
{
  const a = new Array(15).fill(4), b = new Array(15).fill(4); a[0] = 3; a[1] = 3; a[2] = 3; // A 3 UP thru 15, 3 to play
  const st = matchStatus(singles(a, b));
  ok(st.dormie && st.score === "3 UP" && /Dormie/.test(st.detail), "dormie: 3 UP with 3 to play -> 'Dormie · thru 15'");
}
// ---- won 3&2 (closed out), extra holes scored after do not change it ----
{
  const a = new Array(16).fill(4), b = new Array(16).fill(4); a[0] = a[1] = a[2] = 3;
  b[15] = 5; // A 4 UP thru 16? holes 0..2 A, 15 A -> 4 UP with 2 to play -> 4&2
  let st = matchStatus(singles(a, b));
  ok(st.phase === "final" && st.score === "4&2" && st.closedOut && st.outcome === "A", "closed out: 4&2");
  const a2 = [...a, 6, 6], b2 = [...b, 3, 3]; // they play on for fun; B wins 17 & 18
  st = matchStatus(singles(a2, b2));
  ok(st.score === "4&2", "holes played after the close-out don't change '4&2'");
  ok(fromSide(st, "A").text === "Won 4&2" && fromSide(st, "B").text === "Lost 4&2", "won / lost wording");
  ok(withTeam(st, team) === "USA win 4&2", "board wording: 'USA win 4&2'");
}
// ---- won on the last hole reads '1 UP', never '1&0' ----
{
  const a = new Array(18).fill(4), b = new Array(18).fill(4); a[17] = 3;
  const st = matchStatus(singles(a, b));
  ok(st.phase === "final" && st.score === "1 UP" && !st.closedOut && st.remaining === 0, "won on 18: '1 UP' (not '1&0')");
  const raw = singles(a, b);
  ok(raw.label === "A 1 UP" && raw.statusShort === "A wins 1 UP", "engine label/statusShort also read '1 UP' on the 18th (was 'A 1&0')");
}
// ---- dormie then halve the last -> won 1 UP ----
{
  const a = new Array(18).fill(4), b = new Array(18).fill(4); a[0] = 3;
  const st = matchStatus(singles(a, b));
  ok(st.score === "1 UP" && st.outcome === "A", "1 UP after halving the dormie hole");
}
// ---- halved ----
{
  const a = new Array(18).fill(4), b = new Array(18).fill(4); a[0] = 3; b[1] = 3;
  const st = matchStatus(singles(a, b));
  ok(st.phase === "final" && st.outcome === "halved" && st.score === "Halved", "halved over 18");
  ok(fromSide(st, "A").tone === "halved" && withTeam(st, team) === "Halved", "halved wording");
  ok(st.points.A === 0.5 && st.points.B === 0.5, "halved = ½ each");
}
// ---- never stroke totals: A shoots far more strokes but wins more holes ----
{
  const a = [3, 3, 3, 9, 9, 9, 9], b = [4, 4, 4, 4, 5, 4, 5]; // A 3 holes, B 4 holes; strokes A=45 B=30
  const st = matchStatus(singles(a, b));
  ok(st.leader === "B" && st.score === "1 UP", "status follows holes won, not stroke totals");
  ok(!/[+]|\bE\b|\b45\b|\b30\b/.test(st.score + st.detail), "no stroke-total vocabulary in status");
}
// ---- Four-Ball (better ball) ----
{
  const r = computeMatch({ format: "fourball", method: "gross", sideA: [{ id: "a1", hcp: 0 }, { id: "a2", hcp: 0 }], sideB: [{ id: "b1", hcp: 0 }, { id: "b2", hcp: 0 }],
    gross: { a1: fill([5, 5, 5]), a2: fill([3, 6, 6]), b1: fill([4, 4, 4]), b2: fill([7, 7, 7]) }, course });
  const st = matchStatus(r);
  ok(st.score === "1 UP" && st.leader === "B" && st.thru === 3, "four-ball: better ball per hole (A wins 1, B wins 2) -> B 1 UP thru 3");
  ok(formatInfo("fourball").rule.includes("Better ball") && !formatInfo("fourball").teamBall, "four-ball described as better ball, per-player");
}
// ---- Foursomes (alternate shot) ----
{
  const r = computeMatch({ format: "foursomes", method: "gross", sideA: [{ id: "a1", hcp: 0 }, { id: "a2", hcp: 0 }], sideB: [{ id: "b1", hcp: 0 }, { id: "b2", hcp: 0 }],
    gross: { A: fill([4, 4, 3, 5]), B: fill([5, 4, 4, 5]) }, course });
  const st = matchStatus(r);
  ok(st.score === "2 UP" && st.leader === "A" && st.thru === 4, "foursomes: one ball per side -> A 2 UP thru 4");
  ok(formatInfo("foursomes").rule.includes("Alternate shot") && formatInfo("foursomes").teamBall, "foursomes described as alternate shot, team ball");
  const r2 = computeMatch({ format: "foursomes", method: "gross", sideA: [{ id: "a1", hcp: 0 }, { id: "a2", hcp: 0 }], sideB: [{ id: "b1", hcp: 0 }, { id: "b2", hcp: 0 }],
    gross: { A: fill(new Array(13).fill(4)), B: fill([5, 5, 5, 5, 5, 5, 4, 4, 4, 4, 4, 4, 4]) }, course });
  const s2 = matchStatus(r2);
  ok(s2.phase === "final" && s2.score === "6&5", "foursomes close-out: 6&5");
}
// ---- Scramble ----
{
  const r = computeMatch({ format: "scramble", method: "gross", sideA: [{ id: "a1", hcp: 0 }, { id: "a2", hcp: 0 }], sideB: [{ id: "b1", hcp: 0 }, { id: "b2", hcp: 0 }], gross: { A: fill([4]), B: fill([3]) }, course });
  ok(matchStatus(r).score === "1 UP" && matchStatus(r).leader === "B", "scramble: team ball status");
}
// ---- handicap strokes respected (net) ----
{
  const r = computeMatch({ format: "singles", method: "full", sideA: [{ id: "a", hcp: 0 }], sideB: [{ id: "b", hcp: 18 }], gross: { a: fill([4]), b: fill([5]) }, course });
  ok(matchStatus(r).score === "AS", "net: an 18-handicap's 5 halves a scratch 4 (stroke on every hole)");
}
// ---- Nassau ----
{
  const a = new Array(18).fill(4), b = new Array(18).fill(4);
  a[0] = 3; a[1] = 3; // A wins front 2 UP
  b[9] = 3; // B wins back 1 UP
  const r = computeMatch({ format: "singles", method: "gross", scoring: "nassau", sideA: [{ id: "a", hcp: 0 }], sideB: [{ id: "b", hcp: 0 }], gross: { a, b }, course });
  const st = matchStatus(r);
  ok(st.nassau && st.nassau.length === 3 && st.nassau.map((s) => s.label).join(",") === "Front 9,Back 9,Overall", "Nassau: Front / Back / Overall segments");
  ok(st.nassau[0].status.leader === "A" && st.nassau[0].status.complete && st.nassau[0].status.score === "Won", "Nassau front: A won");
  ok(st.nassau[1].status.leader === "B" && st.nassau[1].status.score === "Won", "Nassau back: B won");
  ok(st.nassau[2].status.leader === "A", "Nassau overall: A (3 holes to... 2 vs 1)");
  ok(st.phase === "final" && st.score === "2–1" && fromSide(st, "A").text === "Won 2–1" && fromSide(st, "B").tone === "lost", "Nassau final points 2–1 with perspective");
  const live = computeMatch({ format: "singles", method: "gross", scoring: "nassau", sideA: [{ id: "a", hcp: 0 }], sideB: [{ id: "b", hcp: 0 }], gross: { a: fill([3, 4]), b: fill([4, 4]) }, course });
  const ls = matchStatus(live);
  ok(ls.phase === "live" && ls.nassau[0].status.score === "1 UP" && ls.nassau[1].status.score === "—", "Nassau live: front '1 UP', back not started");
}
// ---- points formatting ----
ok(formatPoints(0) === "0" && formatPoints(0.5) === "½" && formatPoints(4.5) === "4½" && formatPoints(14) === "14", "points: 0, ½, 4½, 14");

// ---- Cup standing / sessions / next action on a realistic state ----
const holes = pars.map((par, i) => ({ num: i + 1, par, si: sis[i] }));
const mk = (over = {}) => ({
  name: "Fall Classic", method: "gross", scoring: "match", teams: { A: { name: "Eagles", color: "#15392a" }, B: { name: "Hawks", color: "#9a2b2b" } },
  courses: { c1: { id: "c1", name: "Pine Ridge", holes } }, defaultCourseId: "c1", course: { name: "Pine Ridge", holes },
  roster: [
    { id: "p1", name: "Ann Able", hcp: 0, team: "A" }, { id: "p2", name: "Ben Bold", hcp: 0, team: "A" },
    { id: "p3", name: "Cal Cole", hcp: 0, team: "B" }, { id: "p4", name: "Dee Dunn", hcp: 0, team: "B" },
    { id: "p5", name: "Eve Ezra", hcp: 0, team: null },
  ],
  sessions: [{ id: "s1", name: "Day 1 Four-Ball", format: "fourball", order: 0 }, { id: "s2", name: "Day 2 Singles", format: "singles", order: 1 }],
  matches: [
    { id: "m1", sessionId: "s1", format: "fourball", sideA: ["p1", "p2"], sideB: ["p3", "p4"], scores: { p1: fill(new Array(18).fill(4).map((v, i) => (i < 2 ? 3 : v))), p2: fill(new Array(18).fill(5)), p3: fill(new Array(18).fill(4)), p4: fill(new Array(18).fill(5)) } },
    { id: "m2", sessionId: "s2", format: "singles", sideA: ["p1"], sideB: ["p3"], scores: { p1: fill([4, 4, 4, 4, 4, 4, 4]), p3: fill([3, 3, 4, 4, 4, 4, 4]) } },
    { id: "m3", sessionId: "s2", format: "singles", sideA: ["p2"], sideB: ["p4"], scores: {} },
  ],
  captains: { A: null, B: null }, teamMode: "assign", draft: { first: "A", turn: null, started: false },
  ...over,
});
{
  const s = mk();
  const st = cupStanding(s);
  ok(st.totalPoints === 3 && st.toWin === 2 && st.toRetain === 1.5, "3 points in play: 2 to win, 1½ to retain");
  ok(st.banked.A === 1 && st.banked.B === 0, "confirmed: Eagles 1 (four-ball won 2 UP)");
  ok(st.projected.A === 1 && st.projected.B === 1, "projected adds live leaders only (Hawks 2 UP in singles), not unstarted matches");
  ok(st.remaining === 2 && st.need.A === 1 && st.need.B === 2, "remaining 2 · Eagles need 1 · Hawks need 2");
  ok(!st.clinchedBy && !st.complete && st.liveMatches === 1 && st.started, "not clinched, 1 live");
  const held = cupStanding(mk({ holder: "B" }));
  ok(held.holder === "B" && held.need.B === 1.5 && held.need.A === 1, "holder Hawks need only 1½ to retain; Eagles need 2 to win");
  // finish the Cup: Eagles win m3 → 2 banked → clinched
  const s2 = mk(); s2.matches[2].scores = { p2: fill(new Array(18).fill(3)), p4: fill(new Array(18).fill(4)) };
  const st2 = cupStanding(s2);
  ok(st2.clinchedBy === "A" && st2.winner === "A" && !st2.complete, "Eagles clinch with 2 confirmed while a match is still live");
  // holder retains on a tie
  const s3 = mk({ holder: "B" }); s3.matches[1].scores = { p1: fill(new Array(18).fill(5)), p3: fill(new Array(18).fill(4)) }; s3.matches[2].scores = { p2: fill(new Array(18).fill(4)), p4: fill(new Array(18).fill(4)) };
  const st3 = cupStanding(s3);
  ok(st3.banked.A === 1.5 && st3.banked.B === 1.5 && st3.clinchedBy === "B" && st3.retained && st3.winner === "B" && st3.complete, "1½–1½ with Hawks holding: Hawks retain");
  const s4 = mk(); s4.matches = s3.matches;
  ok(cupStanding(s4).winner === "tie" && !cupStanding(s4).clinchedBy, "1½–1½ with no holder: Cup tied");
}
{
  const s = mk();
  const sums = sessionSummaries(s);
  ok(sums[0].phase === "complete" && sums[0].banked.A === 1 && sums[0].courseName === "Pine Ridge" && sums[0].formatLabel === "Four-Ball", "session 1 complete, Eagles 1–0, course + format named");
  ok(sums[1].phase === "live" && sums[1].live === 1 && sums[1].matches === 2, "session 2 live (1 of 2 matches under way)");
  ok(currentSessionId(sums) === "s2", "current session is the live one");
  const s0 = mk(); s0.matches.forEach((m) => (m.scores = {}));
  ok(currentSessionId(sessionSummaries(s0)) === "s1", "nothing started: first upcoming session");
}
{
  const s = mk();
  const na = nextAction(s, "p1");
  ok(na.kind === "resume" && na.matchId === "m2" && na.headline === "Resume your match vs Cal" && /2 DOWN thru 7/.test(na.sub), "p1: 'Resume your match vs Cal — 2 DOWN thru 7'");
  const nb = nextAction(s, "p3");
  ok(nb.kind === "resume" && /2 UP thru 7/.test(nb.sub), "p3 sees the same match as 2 UP");
  const nc = nextAction(s, "p2");
  ok(nc.kind === "start" && nc.matchId === "m3" && nc.headline === "Tee off vs Dee", "p2: four-ball done, next is singles: 'Tee off vs Dee'");
  ok(nextAction(s, "p5").kind === "awaiting-team", "unassigned golfer: awaiting team");
  ok(nextAction(s, "nobody").kind === "spectator", "unknown viewer: spectator");
  const s2 = mk(); s2.roster.push({ id: "p6", name: "Fay Fox", hcp: 3, team: "A" });
  ok(nextAction(s2, "p6").kind === "awaiting-pairing", "on a team, no match yet: awaiting pairing");
}
{
  const steps = setupSteps(mk());
  ok(steps.map((x) => x.key).join(",") === "course,teams,schedule,live,finalize", "setup steps in workflow order");
  ok(steps[0].done && !steps[1].done && steps[2].done && steps[3].done && !steps[4].done, "setup states: course done, teams has 1 to assign, schedule done, live, not finalized");
  ok(setupSteps(mk({ finalizedAt: 1 }))[4].done, "finalized Cup marks the last step done");
}
{ // frozen inputs: a later handicap edit never changes a played match
  const s = mk({ method: "full" }); s.matches[1].lockedHcps = { p1: 0, p3: 0 }; s.roster[0].hcp = 30;
  ok(matchStatus(matchResultFor(s, s.matches[1])).score === "2 UP", "locked handicaps honored (roster edit after play ignored)");
}

console.log(`Cup match status: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
