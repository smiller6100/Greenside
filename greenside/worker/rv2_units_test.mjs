// RV2 — small pure rules fixed in the second review.
//  A  a Cup's two teams can always be told apart in words: "Team USA" / "Team Europe" read USA / Europe (both used
//     to read "Team"); names that collide when shortened fall back to the full names, then to an (A) / (B) suffix.
//  B  a test round with every hole scored is no longer listed as "in progress".
//  C  a hole diagram a person drew or corrected in GS2 is not captioned "Diagram from OpenStreetMap".
//  D  a season that crosses New Year shows the year on both dates and is named for both years.
//  E  the hole diagram draws hazards that have an outline and no centre point (every workspace-drawn course).
// Run from greenside/: npx esbuild worker/_rv2_entry.ts --bundle --format=esm --outfile=rv2_bundle.mjs && node worker/rv2_units_test.mjs
import { join } from "node:path";
const M = await import(join(process.cwd(), "rv2_bundle.mjs"));
let pass = 0, fail = 0; const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  FAIL " + n + (d ? "  " + d : "")); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const is = (n, got, want) => ok(n, eq(got, want), `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);

// A
is("default names", M.teamPairLabels("Team USA", "Team Europe"), { A: "USA", B: "Europe" });
is("plain names", M.teamPairLabels("Reds", "Blues"), { A: "Reds", B: "Blues" });
is("multi-word after Team", M.teamPairLabels("Team North Shore", "Team Lakeside"), { A: "North Shore", B: "Lakeside" });
is("same first word: full names", M.teamPairLabels("Oak Hill", "Oak Ridge"), { A: "Oak Hill", B: "Oak Ridge" });
is("short names collide, case ignored: full names", M.teamPairLabels("Team Red", "RED Machine"), { A: "Team Red", B: "RED Machine" });
is("identical names: told apart by side", M.teamPairLabels("Team", "Team"), { A: "Team (A)", B: "Team (B)" });
is("identical full names", M.teamPairLabels("Eagles", "eagles "), { A: "Eagles (A)", B: "eagles (B)" });
is("empty names", M.teamPairLabels("", ""), { A: "Team (A)", B: "Team (B)" });
for (const [a, b] of [["Team USA", "Team Europe"], ["Team", "Team"], ["A", "a"], ["", "x"], ["Team Red", "Team Red"]]) { const l = M.teamPairLabels(a, b); ok(`labels differ for ${JSON.stringify([a, b])}`, l.A.trim().toLowerCase() !== l.B.trim().toLowerCase() && l.A.length > 0 && l.B.length > 0, JSON.stringify(l)); }

// B
is("ended", M.testRoundState({ ended: true, holes: 18, players: [{ thru: 3 }] }), "finished");
is("18 of 18 for everyone", M.testRoundState({ ended: false, holes: 18, players: [{ thru: 18 }, { thru: 18 }] }), "all holes scored");
is("one golfer short", M.testRoundState({ ended: false, holes: 18, players: [{ thru: 18 }, { thru: 17 }] }), "in progress");
is("nine-hole card complete", M.testRoundState({ ended: false, holes: 9, players: [{ thru: 9 }] }), "all holes scored");
is("hole count unknown: never claimed complete", M.testRoundState({ ended: false, holes: null, players: [{ thru: 18 }] }), "in progress");
is("no golfers", M.testRoundState({ ended: false, holes: 18, players: [] }), "in progress");

// C
is("straight from OpenStreetMap", M.diagramCredit("osm"), "Diagram from OpenStreetMap");
is("no provenance recorded", M.diagramCredit(null), "Diagram from OpenStreetMap");
is("auto-built", M.diagramCredit("auto"), "Diagram from OpenStreetMap");
for (const p of ["admin", "crowd", "verified", "mapped"]) is(`drawn or corrected in GS2 (${p})`, M.diagramCredit(p), "Course diagram mapped in GS2 (may include © OpenStreetMap data)");

// D
is("across New Year", M.seasonSpan("2026-12-14", "2027-01-10"), "Mon, Dec 14, 2026 – Sun, Jan 10, 2027");
is("within one year", M.seasonSpan("2026-05-04", "2026-09-27"), "Mon, May 4 – Sun, Sep 27, 2026");
is("default name within a year", M.seasonDefaultName("2026-05-04", "2026-09-27"), "2026 Season");
is("default name across New Year", M.seasonDefaultName("2026-12-14", "2027-01-10"), "2026–27 Season");
is("no end date yet", M.seasonDefaultName("2026-05-04", ""), "2026 Season");

// E  a hazard drawn in the mapping workspace has an outline and no centre point: the diagram works the centre out
//    (it used to stop with an error), and leaves out anything it cannot draw.
{ const sq = [[43, -88], [43, -87.998], [43.002, -87.998], [43.002, -88]];
  is("outline only: centre is the outline's middle", M.diagramHazards([{ kind: "bunker", poly: sq }]).map((h) => [h.kind, h.poly.length, +h.c[0].toFixed(4), +h.c[1].toFixed(4)]), [["bunker", 4, 43.001, -87.999]]);
  is("a given centre is kept", M.diagramHazards([{ kind: "water", poly: sq, c: [43.0005, -87.9995], yards: 150 }])[0].c, [43.0005, -87.9995]);
  is("a broken centre is replaced", M.diagramHazards([{ kind: "water", poly: sq, c: [null, "x"] }])[0].c.map((v) => +v.toFixed(4)), [43.001, -87.999]);
  is("no outline, two points, bad points, no kind: left out", M.diagramHazards([{ kind: "bunker" }, { kind: "bunker", poly: [[43, -88], [43, -87.9]] }, { kind: "water", poly: [[43, -88], [NaN, 1], null, [43, -87.9]] }, { poly: sq }, null, 7]), []);
  is("bad points are dropped from a usable outline", M.diagramHazards([{ kind: "water", poly: [...sq, [NaN, 2], null] }])[0].poly.length, 4);
  is("not a list", M.diagramHazards(undefined), []); is("no hazards", M.diagramHazards([]), []); }

// plurals used by the fixed labels
is("1 group", M.plural(1, "group"), "1 group"); is("2 groups", M.plural(2, "group"), "2 groups"); is("1 entry", M.plural(1, "entry", "entries"), "1 entry"); is("3 entries", M.plural(3, "entry", "entries"), "3 entries");
console.log(`\nRV2 units: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
