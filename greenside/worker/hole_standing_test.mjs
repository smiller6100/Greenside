// P15-A — the one-line standing in the hole selector (src/lib/holeStanding.ts), against the round's own calculations.
// Which game and which match is shown on a hole, in whose words, and in what tone; and that no number is worked out twice.
// Run: node worker/hole_standing_test.mjs
import { build } from "esbuild";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { tmpdir } from "os";
const here = dirname(fileURLToPath(import.meta.url)), out = join(tmpdir(), `holestanding_${process.pid}.mjs`);
await build({ stdin: { contents: `export * from "./src/lib/holeStanding.ts"; export { computeGames, holesUp, sixesSegs } from "./src/lib/golf.ts"; export { roundBoards } from "./src/lib/games/round.ts"; export { computeMatch } from "./src/lib/cup.ts";`, resolveDir: join(here, ".."), loader: "ts" }, bundle: true, format: "esm", outfile: out, logLevel: "silent" });
const { roundStandings, cupStandings, tourStanding, shortNames, computeGames, holesUp, sixesSegs, roundBoards, computeMatch } = await import(out);
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : (fail++, console.log("  FAIL:", m)); };
const eq = (a, b, m) => ok(a === b, `${m}: "${a}" (expected "${b}")`);
const P = (id, name) => ({ id, name, hcp: 0 });
const FOUR = [P("p1", "Sam Miller"), P("p2", "Bruce Hale"), P("p3", "Cy Moreau"), P("p4", "Di Larsen")];
const course = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1 }));
const card = (a) => Object.fromEntries(a.map((v, i) => [i + 1, v]).filter(([, v]) => v != null));
const st = (o, sc = {}) => ({ players: FOUR, course, formats: { net: true }, handicapMode: "gross", scores: Object.fromEntries(Object.entries(sc).map(([k, a]) => [k, card(a)])), ...o });
const line = (s) => (s ? [s.game, s.scope, [s.who, s.text].filter(Boolean).join(" "), s.detail].filter(Boolean).join(" · ") : "");
const view = (state, me, hole) => roundStandings(state, computeGames(state), roundBoards(state), me, hole);
const top = (state, me, hole) => view(state, me, hole)[0];

// ---- Sixes: the segment the hole is in, in the golfer's own words
{ const s = st({ games: { sixes: true } }, { p1: [3, 4, 4], p2: [4, 4, 4], p3: [4, 4, 4], p4: [4, 4, 4] });
  eq(line(top(s, "p1", 3)), "Sixes · Holes 1–6 · Sam/Bruce 1 up", "sixes, the leader"); eq(top(s, "p1", 3).tone, "up", "green for the side that is up");
  eq(line(top(s, "p3", 3)), "Sixes · Holes 1–6 · Cy/Di 1 down", "sixes, the other side reads its own names"); eq(top(s, "p3", 3).tone, "down", "red for the side that is down");
  eq(line(top(s, null, 3)), "Sixes · Holes 1–6 · Sam/Bruce 1 up", "a scorekeeper reads who leads"); eq(top(s, null, 3).tone, "even", "and in no colour");
  eq(line(top(s, "p1", 7)), "Sixes · Holes 7–12 · Sam/Cy v Bruce/Di", "the next segment, before a score: who plays whom");
  eq(line(top(s, "p1", 18)), "Sixes · Holes 13–18 · Sam/Di v Bruce/Cy", "the last segment");
  eq(line(top(st({ games: { sixes: true } }, { p1: [4], p2: [4], p3: [4], p4: [4] }), "p1", 1)), "Sixes · Holes 1–6 · All square", "level");
  for (const g of sixesSegs(FOUR)) for (let h = g.lo; h <= g.hi; h++) { const x = top(s, "p1", h), up = holesUp(s, g.a, g.b, g.lo, g.hi); ok(x.scope === `Holes ${g.lo}–${g.hi}` && (up === 0 ? !/\d (up|down)/.test(x.text) : x.text === `${Math.abs(up)} ${up > 0 ? "up" : "down"}`), `hole ${h}: the segment's own standing (${line(x)})`); } }
// ---- Nassau: front, back, overall; the sides the golfers chose; the press
{ const sc = { p1: [5, 5, 4], p2: [5, 5, 4], p3: [4, 5, 4], p4: [5, 5, 4] }, s = st({ games: { nassau: true } }, sc);
  eq(line(top(s, "p1", 3)), "Nassau · Front 9 · Sam/Bruce 1 down", "nassau front"); eq(line(top(s, "p1", 12)), "Nassau · Back 9 · Sam/Bruce v Cy/Di", "nassau back");
  const all = view(s, "p1", 3); eq(all.map((x) => x.scope).join(), "Front 9,Overall,Back 9", "front, overall and back are all in the list"); eq(line(all[1]), "Nassau · Overall · Sam/Bruce 1 down", "overall");
  eq(all[0].press.start, 3, "the side that is down may press from this hole"); eq(top(s, "p3", 3).press.start, null, "the side that is up may not"); eq(top(s, null, 3).press.start, null, "nor may a scorekeeper"); eq(top(s, "p1", 9).press.start, null, "nor from the last hole of the nine");
  const pr = st({ games: { nassau: true }, presses: { nassau: [2] } }, sc), t = top(pr, "p1", 3); ok(t.press.start === null && t.press.undo === 2 && t.press.list.length === 1 && t.press.list[0].text === "All square", `a running press: one at a time, its own standing (${JSON.stringify(t.press)})`); eq(top(pr, "p3", 3).press.undo, null, "the other side cannot undo it");
  const chosen = st({ games: { nassau: true }, teams: ["p1", "p3"] }, sc); eq(line(top(chosen, "p1", 3)), "Nassau · Front 9 · Sam/Cy 1 up", "the sides chosen for the round, as on the Games page"); }
// ---- several games: the match this hole belongs to first, then totals, then points
{ const s = st({ games: { sixes: true, nines: false, vegas: true, bestball: true, bbb: true }, bbb: {} }, { p1: [3, 4], p2: [4, 4], p3: [4, 5], p4: [5, 5] }); const v = view(s, "p1", 2), g = computeGames(s);
  eq(v[0].game, "Sixes", "the match on this hole leads"); ok(["Vegas", "Best Ball", "Bingo Bango Bongo"].every((n) => v.some((x) => x.game === n)), "the others are in the list");
  const d = g.vegas.pts[0] - g.vegas.pts[1]; eq(line(v.find((x) => x.game === "Vegas")), d ? `Vegas · Sam/Bruce ${Math.abs(d)} ${d > 0 ? "ahead" : "behind"}` : "Vegas · All even", "vegas points as calculated");
  const b = g.bestball.b.toPar - g.bestball.a.toPar; eq(line(v.find((x) => x.game === "Best Ball")), b ? `Best Ball · Sam/Bruce ${Math.abs(b)} ${b > 0 ? "ahead" : "behind"}` : "Best Ball · All even", "best ball strokes as calculated");
  eq(line(v.find((x) => x.key === "bbb")), "Bingo Bango Bongo · Not started", "a game nobody has scored in"); }
// ---- the catalog's games
{ const two = FOUR.slice(0, 2), m = (sc, me, h = 1) => top({ ...st({ gameId: "match-singles", gameConfig: { competition: "gross" } }, sc), players: two }, me, h);
  eq(line(m({ p1: [3, 4], p2: [4, 4] }, "p1")), "Match · You 1 up · thru 2", "singles"); eq(line(m({ p1: [3, 4], p2: [4, 4] }, "p2")), "Match · You 1 down · thru 2", "singles, the other golfer"); eq(m({ p1: [3, 4], p2: [4, 4] }, "p2").tone, "down", "in red");
  eq(line(m({}, "p1")), "Match · You v Bruce", "not started"); eq(line(m({ p1: Array(10).fill(3), p2: Array(10).fill(4) }, "p2")), "Match · You lost 10&8", "lost early"); eq(line(m({ p1: Array(10).fill(3), p2: Array(10).fill(4) }, null)), "Match · Sam won 10&8", "a watcher reads who won");
  eq(line(m({ p1: Array(18).fill(4), p2: Array(18).fill(4) }, "p1")), "Match · Halved", "halved"); }
for (const id of ["match-fourball", "better-ball", "nassau", "six-six-six", "round-robin", "skins-gross", "skins-net", "stableford", "stableford-modified", "wolf", "vegas", "nine-points", "ctp"]) {
  const s = st({ gameId: id, ...(id === "nine-points" ? { players: FOUR.slice(0, 3) } : {}) }, { p1: [3, 4, 5], p2: [4, 4, 4], p3: [4, 5, 4], p4: [5, 5, 4] }), bs = roundBoards(s); ok(bs[0]?.result.ok, `${id}: a board`); if (!bs[0]?.result.ok) continue;
  for (const me of ["p1", id === "nine-points" ? "p3" : "p4", null]) { const v = view(s, me, 2); ok(v.length > 0 && v[0].rank < 5 && v.every((x) => x.game && (x.who || x.text) && !/undefined|NaN|\?/.test(line(x))), `${id}: a standing for ${me || "a watcher"} (${line(v[0])})`); } }
{ const s = st({ gameId: "six-six-six" }, { p1: [3, 4, 5], p2: [4, 4, 4], p3: [4, 5, 4], p4: [5, 5, 4] }), r = roundBoards(s)[0].result; for (const h of [1, 7, 13]) ok(top(s, "p1", h).scope === r.lines[Math.floor((h - 1) / 6)].label.split(":")[0], `catalog sixes, hole ${h}: its own segment`);
  const k = view(st({ gameId: "skins-gross" }, { p1: [3], p2: [4], p3: [4], p4: [4] }), "p1", 1)[0]; ok(/1st/.test(k.detail) && k.tone === "up", `skins: the golfer's own count and place (${line(k)})`); }
// ---- names
{ const n = shortNames([P("a", "Sam Miller"), P("b", "Sam Hale"), P("c", "Cy Moreau"), P("d", "Di"), P("e", "Lee Park"), P("f", "Lee Pine")]); eq(["a", "b", "c", "d", "e", "f"].map(n).join("|"), "Sam M|Sam H|Cy|Di|Lee Park|Lee Pine", "two golfers with one first name are told apart"); }
eq(line(top(st({ games: { sixes: true } }, { p1: [3], p2: [4], p3: [4], p4: [4] }), "p1", 1)), "Sixes · Holes 1–6 · Sam/Bruce 1 up", "the line in full (it is also the button's spoken name)");
// ---- a tournament match
{ const T = (o) => line(tourStanding({ label: "Match", value: "1 UP", detail: "thru 7", tone: "up", mine: ["p1"], theirs: ["p3"], ...o }, FOUR, "p1")[0]);
  eq(T({}), "Match · You 1 up · thru 7", "tournament match"); eq(T({ value: "AS", tone: "even" }), "Match · All square · thru 7", "level"); eq(T({ value: "Lost 3&2", tone: "lost", detail: "Match complete" }), "Match · You lost 3&2", "lost"); eq(T({ detail: "Cards differ · hole 3" }), "Match · You 1 up · Cards differ · hole 3", "a disputed hole still says so"); eq(tourStanding(null, FOUR, "p1").length, 0, "no match, no line"); }
// ---- the Ryder Cup
{ const pars = Array(18).fill(4), sis = pars.map((_, i) => i + 1), fill = (a) => [...a, ...Array(18 - a.length).fill(null)], A = [P("a", "Alex Reed")], B = [P("b", "Jo Stone")];
  const m = (ga, gb, x = {}) => computeMatch({ format: "singles", method: "gross", sideA: [{ id: "a", hcp: 0 }], sideB: [{ id: "b", hcp: 0 }], gross: { a: fill(ga), b: fill(gb) }, course: { pars, sis }, ...x });
  const c = (r, meId, h = 0) => cupStandings(r, { format: "Singles", a: A, b: B, meId, h }), l = (r, me, h) => line(c(r, me, h)[0]);
  eq(l(m([3, 4], [4, 4]), "a"), "Singles · You 1 up · thru 2", "cup, up"); eq(l(m([3, 4], [4, 4]), "b"), "Singles · You 1 down · thru 2", "cup, down"); eq(l(m([3, 4], [4, 4]), null), "Singles · Alex 1 up · thru 2", "cup, a watcher"); eq(l(m([4], [4]), "a"), "Singles · All square · thru 1", "cup, level"); eq(l(m([], []), "a"), "Singles · You v Jo", "cup, not started");
  for (const scoring of ["match", "nassau"]) { const w = c({ ...m([3, 4], [4, 4], { scoring }), waiting: true }, "a"); ok(w.length === 1 && w[0].tone === "even", `cup ${scoring}, waiting for a handicap: one neutral line`); eq(line(w[0]), "Singles · Handicap needed · thru 2", `cup ${scoring}, waiting for a handicap: no standing`); }
  const n = m([3, 4], [4, 4], { scoring: "nassau" }); eq(l(n, "a", 1), "Nassau · Front 9 · You 1 up", "cup nassau, front"); eq(l(n, "a", 10), "Nassau · Back 9 · You v Jo", "cup nassau, back"); eq(c(n, "a", 1).length, 3, "all three are in the list");
  const con = m([3, 4], [4, 4], { scoring: "nassau", concededBy: "A" }); eq(l(con, "a", 1), "Nassau · Front 9 · You lost by concession", "up when they conceded: the result, not the holes"); }
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
