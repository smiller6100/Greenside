// RV1 — small pure rules fixed in review.
//  A  a round started from a league week is listed and filtered as a League round, while its authority (source)
//     stays a casual round's: statistics and handicap rules do not change.
//  B  an outing offers the organizer's foursomes at sign-up (never a made-up 36), and a group the organizer filled
//     beyond that number stays joinable.
//  C  the mapping workspace keeps a hole's centreline attached to the tee and green it was drawn between.
//  D  a locally served copy of the app never falls back to the live site's socket host.
// Run from greenside/: npx esbuild worker/_rv1_entry.ts --bundle --format=esm --outfile=rv1_bundle.mjs --alias:react=./worker/_mock_react.mjs && node worker/rv1_units_test.mjs
import { join } from "node:path";
const M = await import(join(process.cwd(), "rv1_bundle.mjs"));
let pass = 0, fail = 0; const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  FAIL " + n + (d ? "  " + d : "")); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---- A
const holes = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, yards: 380 }));
const rec = (o) => ({ code: "ABCD", me: "p1", players: [{ id: "p1", name: "Amy" }], course: holes, scores: { p1: Object.fromEntries(holes.map((h) => [h.num, 4])) }, stats: {}, courseName: "Kestrel", endedAt: 1000, savedAt: 1000, env: "prod", teamMode: "individual", parKnown: true, ...o });
const lg = rec({ source: "casual", league: { code: "LG1234", eventId: "e1", name: "Thursday" } });
ok("a league week's round is played as League", M.playedAsOf(lg) === "league");
ok("its authority stays casual (stats and handicap rules unchanged)", M.sourceOf(lg) === "casual" && M.isFinalized(lg) === true);
ok("a plain casual round stays Casual", M.playedAsOf(rec({ source: "casual" })) === "casual");
ok("an empty or malformed league note does not relabel a round", M.playedAsOf(rec({ source: "casual", league: {} })) === "casual" && M.playedAsOf(rec({ source: "casual", league: { code: 7 } })) === "casual" && M.playedAsOf(rec({ source: "casual", league: "LG" })) === "casual");
ok("managed and imported rounds keep their own kind", M.playedAsOf(rec({ source: "outing", league: { code: "LG1234" } })) === "outing" && M.playedAsOf(rec({ source: "import", imported: true, league: { code: "LG1234" } })) === "import" && M.playedAsOf(rec({ source: "tournament", league: { code: "LG1234" } })) === "tournament");
{ const rms = [M.roundMetrics(lg), M.roundMetrics(rec({ code: "WXYZ", source: "casual" }))];
  ok("both rounds produce statistics", rms.every((r) => r && r.gross === 72), JSON.stringify(rms.map((r) => r && r.gross)));
  ok("Stats offers League and Casual as kinds", eq(M.filterOptions(rms).kinds, ["casual", "league"]), JSON.stringify(M.filterOptions(rms).kinds));
  ok("the League filter selects exactly the league round", eq(M.filterRounds(rms, { ...M.DEFAULT_FILTER, kind: "league" }, 2000).map((r) => r.code), ["ABCD"]) && eq(M.filterRounds(rms, { ...M.DEFAULT_FILTER, kind: "casual" }, 2000).map((r) => r.code), ["WXYZ"])); }

// ---- B
ok("the organizer's number is the limit", M.outingGroupLimit({ outing: true, groupCount: 4, players: [] }) === 4);
ok("no number recorded: the full range (older outings)", M.outingGroupLimit({ outing: true, players: [] }) === 36 && M.outingGroupLimit({ outing: true, groupCount: 0 }) === 36 && M.outingGroupLimit({ outing: true, groupCount: 2.5 }) === 36);
ok("not an outing: no limit applies", M.outingGroupLimit({ outing: false, groupCount: 4 }) === 36 && M.outingGroupLimit(null) === 36);
ok("a group the organizer filled beyond the number is open", M.outingGroupLimit({ outing: true, groupCount: 3, players: [{ group: "5" }, { group: "2" }, { group: "A" }, {}] }) === 5);
ok("never more than 36", M.outingGroupLimit({ outing: true, groupCount: 40 }) === 36 && M.outingGroupLimit({ outing: true, groupCount: 3, players: [{ group: "99" }] }) === 36);
{ const st = { outing: true, groupCount: 3, players: [] };
  ok("groups 1..3 are open; 0, 4, 9, text and padded numbers are not", ["1", "2", "3"].every((g) => M.outingGroupOpen(st, g)) && ["0", "4", "9", "A", "", null, "03", "2.0", "-1"].every((g) => !M.outingGroupOpen(st, g))); }

// ---- C
const tee = [43.1, -88.1], green = [43.103, -88.1], mid = [43.1015, -88.1004];
{ const h = { tee, greenC: green, line: [tee, green], keep: 1 }; const t2 = [43.0995, -88.1003];
  const a = M.moveTee(h, t2); ok("moving the tee moves the line's start", eq(a.tee, t2) && eq(a.line, [t2, green]) && a.keep === 1 && eq(h.line, [tee, green]), JSON.stringify(a));
  const g2 = [43.1034, -88.0996]; const b = M.moveGreenC(a, g2); ok("moving the green moves the line's end", eq(b.greenC, g2) && eq(b.line, [t2, g2]), JSON.stringify(b)); }
{ const h = { tee, greenC: green, line: [tee, mid, green] }; const a = M.moveTee(h, [43.0999, -88.1]);
  ok("a dogleg keeps its middle points", a.line.length === 3 && eq(a.line[1], mid) && eq(a.line[0], [43.0999, -88.1]) && eq(a.line[2], green)); }
{ const back = [43.0994, -88.1002]; const h = { tee, greenC: green, line: [back, green] }; const a = M.moveTee(h, [43.1001, -88.1]);
  ok("a line drawn from somewhere else (a back tee box) is left where the mapper put it", eq(a.line, [back, green]) && eq(a.tee, [43.1001, -88.1])); }
{ const stored = [43.10000, -88.10000], drawn = [43.100004, -88.099996];
  ok("the same point after a 5-decimal round trip still counts as attached", M.samePoint(stored, drawn) && !M.samePoint(stored, [43.10003, -88.1]) && !M.samePoint(null, stored)); }
{ ok("placing the tee when only the green exists draws the line", eq(M.moveTee({ greenC: green, line: [] }, tee).line, [tee, green]));
  ok("placing the green when only the tee exists draws the line", eq(M.moveGreenC({ tee, line: [] }, green).line, [tee, green]));
  ok("a first tee with nothing else draws no line", eq(M.moveTee({ line: [] }, tee).line, [])); }

// ---- D
const LIVE = "greenside.smiller6100.workers.dev";
ok("local copies never fall back to the live service", ["localhost", "127.0.0.1", "127.8.9.1", "[::1]", "::1", "LOCALHOST"].every((h) => eq(M.roundHosts(h + ":8931", h), [h + ":8931"])));
ok("the public site may fall back to it", ["greensidestrokes.com", "www.greensidestrokes.com", "GreensideStrokes.com"].every((h) => eq(M.roundHosts(h, h), [h, LIVE])));
ok("the live service itself, a test site, a preview, a look-alike or no host: only where it was served from", [LIVE, "greenside-test.smiller6100.workers.dev", "abc123-greenside.smiller6100.workers.dev", "greensidestrokes.com.example.org", "test.greensidestrokes.com", "192.168.1.20", ""].every((h) => eq(M.roundHosts(h, h), [h])));
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
