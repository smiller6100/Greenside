// Simulator scorecards for the reader's tests. IMPORTANT: these are GS2's OWN RECONSTRUCTIONS of the kinds of layout
// simulator software shows (wide row, split nines, tall phone list, results list). They were not copied from, checked
// against or supplied by any simulator company, so passing them is evidence about LAYOUTS, not about any named product.
// Every name, course and score is invented. `reply` is what a vision model could return for the picture: the text of the
// table, sometimes with the mistakes such models make (a dropped column, a lost label, a misread digit).
export const PAR = [4, 5, 3, 4, 4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 4, 5];            // 36 + 36
export const SI = [7, 3, 15, 1, 11, 5, 17, 9, 13, 8, 16, 2, 6, 12, 4, 18, 10, 14];
export const YDS = [402, 531, 168, 441, 377, 412, 155, 548, 389, 398, 181, 446, 562, 371, 429, 143, 405, 519];
export const AVA = [5, 6, 3, 5, 4, 5, 4, 6, 4, 5, 3, 5, 6, 4, 5, 3, 5, 6];              // 42 + 42 = 84 (+12)
export const BO = [4, 5, 4, 6, 5, 4, 3, 7, 5, 4, 4, 5, 5, 5, 4, 4, 6, 5];                // 43 + 42 = 85
export const CY = [6, 7, 4, 7, 5, 6, 5, 8, 6, 6, 4, 6, 8, 5, 6, 4, 6, 7];                // 54 + 52 = 106
export const AVA_PUTTS = [2, 2, 1, 2, 2, 2, 2, 3, 1, 2, 1, 2, 2, 2, 2, 1, 2, 2];         // 17 + 16 = 33
const S = (a) => a.map(String), sum = (a) => a.reduce((t, x) => t + x, 0), F = (a) => a.slice(0, 9), B = (a) => a.slice(9);
const HOLES = S(PAR.map((_, i) => i + 1));
export const wide = (a) => [...S(F(a)), String(sum(F(a))), ...S(B(a)), String(sum(B(a))), String(sum(a))];
const WIDE_H = ["Hole", ...HOLES.slice(0, 9), "OUT", ...HOLES.slice(9), "IN", "TOT"];
const drop = (a, i) => a.filter((_, k) => k !== i);
const J = (o) => JSON.stringify({ course: "", system: "", date: "", lines: [], ...o });
const t = (header, rows, title = "") => ({ title, header, rows });

export const CARDS = [
  { id: "wide-single", what: "one golfer, eighteen holes in one wide row with par, index and yards",
    reply: J({ course: "Harbor Links (Virtual)", date: "Dec 14, 2026", tables: [t(WIDE_H, [["Par", ...wide(PAR)], ["HCP", ...S(F(SI)), "", ...S(B(SI)), "", ""], ["Yards", ...wide(YDS)], ["Ava Lind", ...wide(AVA)], ["Putts", ...wide(AVA_PUTTS)]])] }),
    want: { course: "Harbor Links (Virtual)", date: "2026-12-14", holes: 18, par: PAR, si: SI, yards: YDS, players: [{ name: "Ava Lind", scores: AVA, putts: AVA_PUTTS, total: 84 }] } },
  { id: "wide-three", what: "three golfers in one table",
    reply: J({ course: "Cedar Mesa", tables: [t(WIDE_H, [["PAR", ...wide(PAR)], ["Ava", ...wide(AVA)], ["Bo", ...wide(BO)], ["Cy", ...wide(CY)]])] }),
    want: { holes: 18, par: PAR, players: [{ name: "Ava", scores: AVA, total: 84 }, { name: "Bo", scores: BO, total: 85 }, { name: "Cy", scores: CY, total: 106 }] } },
  { id: "split-nines", what: "front and back nine as two tables, the back one numbered 10 to 18, scores in brackets and circles",
    reply: J({ course: "Glacier Run", tables: [
      t(["HOLE", ...HOLES.slice(0, 9), "OUT"], [["PAR", ...S(F(PAR)), "36"], ["AVA", "5", "6", "(3)", "5", "4", "5", "[4]", "6", "4", "42"], ["BO", ...S(F(BO)), "43"]]),
      t(["HOLE", ...HOLES.slice(9), "IN", "TOTAL"], [["PAR", ...S(B(PAR)), "36", "72"], ["AVA", "5", "3°", ...S(B(AVA)).slice(2), "42", "84"], ["BO", ...S(B(BO)), "42", "85"]])] }),
    want: { holes: 18, par: PAR, players: [{ name: "AVA", scores: AVA, total: 84 }, { name: "BO", scores: BO, total: 85 }] } },
  { id: "split-renumbered", what: "the back nine printed as holes 1 to 9 again, ending in IN",
    reply: J({ tables: [t(["HOLE", ...HOLES.slice(0, 9), "OUT"], [["PAR", ...S(F(PAR)), "36"], ["Ava", ...S(F(AVA)), "42"]]), t(["HOLE", ...HOLES.slice(0, 9), "IN"], [["PAR", ...S(B(PAR)), "36"], ["Ava", ...S(B(AVA)), "42"]])] }),
    want: { holes: 18, par: PAR, players: [{ name: "Ava", scores: AVA, total: 84 }] } },
  { id: "tall-list", what: "a tall phone list, one line per hole, with putts, fairway and green columns",
    reply: J({ course: "Copper Dunes", tables: [t(["Hole", "Par", "Score", "Putts", "FIR", "GIR"], [
      ...PAR.map((p, i) => [String(i + 1), String(p), String(AVA[i]), String(AVA_PUTTS[i]), p === 3 ? "-" : i % 2 ? "Y" : "L", AVA[i] - AVA_PUTTS[i] <= p - 2 ? "Y" : "N"]), ["Total", "72", "84", "33", "", ""]])] }),
    want: { holes: 18, par: PAR, players: [{ name: "", scores: AVA, putts: AVA_PUTTS, total: 84, fir: PAR.map((p, i) => (p === 3 ? null : i % 2 ? "hit" : "left")), gir: PAR.map((p, i) => AVA[i] - AVA_PUTTS[i] <= p - 2) }] } },
  { id: "tall-two", what: "a tall list with one column per golfer",
    reply: J({ tables: [t(["Hole", "Par", "Ava", "Bo"], [...PAR.map((p, i) => [String(i + 1), String(p), String(AVA[i]), String(BO[i])]), ["OUT", "36", "42", "43"], ["IN", "36", "42", "42"], ["TOTAL", "72", "84", "85"]])] }),
    want: { holes: 18, par: PAR, players: [{ name: "Ava", scores: AVA, total: 84 }, { name: "Bo", scores: BO, total: 85 }] } },
  { id: "putts-each", what: "each golfer followed by a putts row of their own",
    reply: J({ tables: [t(WIDE_H, [["Par", ...wide(PAR)], ["Ava", ...wide(AVA)], ["Putts", ...wide(AVA_PUTTS)], ["Bo", ...wide(BO)], ["Bo putts", ...wide(PAR.map(() => 2))]])] }),
    want: { holes: 18, players: [{ name: "Ava", scores: AVA, putts: AVA_PUTTS }, { name: "Bo", scores: BO, putts: PAR.map(() => 2) }] } },
  { id: "nine", what: "a nine-hole round on a nine-hole card",
    reply: J({ course: "Short Loop", tables: [t(["Hole", ...HOLES.slice(0, 9), "Total"], [["Par", ...S(F(PAR)), "36"], ["Ava", ...S(F(AVA)), "42"]])] }),
    want: { holes: 9, par: F(PAR), players: [{ name: "Ava", scores: F(AVA), total: 42 }] } },
  { id: "nine-of-eighteen", what: "nine holes played, the printed back nine empty",
    reply: J({ tables: [t(WIDE_H, [["Par", ...wide(PAR)], ["Ava", ...S(F(AVA)), "42", ...Array(9).fill(""), "", "42"]])] }),
    want: { holes: 9, par: F(PAR), players: [{ name: "Ava", scores: F(AVA), total: 42 }] } },
  { id: "back-only", what: "a back nine only: holes keep their numbers",
    reply: J({ tables: [t(["Hole", ...HOLES.slice(9), "IN"], [["Par", ...S(B(PAR)), "36"], ["Ava", ...S(B(AVA)), "42"]])] }),
    want: { holes: 9, holeNums: [10, 11, 12, 13, 14, 15, 16, 17, 18], par: B(PAR), players: [{ name: "Ava", scores: B(AVA), total: 42 }] } },
  { id: "plain-text", what: "the model ignored the JSON request and printed a pipe table",
    reply: ["```", `| Hole | ${WIDE_H.slice(1).join(" | ")} |`, `|---|${"---|".repeat(21)}`, `| Par | ${wide(PAR).join(" | ")} |`, `| Ava Lind | ${wide(AVA).join(" | ")} |`, "```"].join("\n"),
    want: { holes: 18, par: PAR, players: [{ name: "Ava Lind", scores: AVA, total: 84 }] } },
  { id: "spaces-text", what: "columns separated by spaces only",
    reply: [`HOLE ${WIDE_H.slice(1).join(" ")}`, `PAR ${wide(PAR).join(" ")}`, `Ava Lind ${wide(AVA).join(" ")}`, `Bo ${wide(BO).join(" ")}`].join("\n"),
    want: { holes: 18, par: PAR, players: [{ name: "Ava Lind", scores: AVA, total: 84 }, { name: "Bo", scores: BO, total: 85 }] } },
  // ---- shifted columns
  { id: "shift-no-totals", what: "a golfer's row without the OUT / IN / TOT columns the header has",
    reply: J({ tables: [t(WIDE_H, [["Par", ...wide(PAR)], ["Ava", ...S(AVA)]])] }), want: { holes: 18, players: [{ name: "Ava", scores: AVA }] } },
  { id: "shift-out-dropped", what: "the model dropped OUT from one row: every back-nine score slid one hole; the row's IN and total prove where it belongs",
    reply: J({ tables: [t(WIDE_H, [["Par", ...wide(PAR)], ["Ava", ...drop(wide(AVA), 9)]])] }), want: { holes: 18, players: [{ name: "Ava", scores: AVA, total: 84 }] } },
  { id: "shift-handicap-extra", what: "an extra course-handicap column after the name",
    reply: J({ tables: [t(WIDE_H, [["Par", ...wide(PAR)], ["Ava", "14", ...wide(AVA)]])] }), want: { holes: 18, players: [{ name: "Ava", scores: AVA, total: 84 }] } },
  { id: "shift-net-extra", what: "an extra net column at the end",
    reply: J({ tables: [t(WIDE_H, [["Par", ...wide(PAR)], ["Ava", ...wide(AVA), "70"]])] }), want: { holes: 18, players: [{ name: "Ava", scores: AVA, total: 84 }] } },
  { id: "shift-label-lost", what: "the golfer's name was lost, so the row has no label cell",
    reply: J({ tables: [t(WIDE_H, [["Par", ...wide(PAR)], wide(AVA)])] }), want: { holes: 18, players: [{ name: "", scores: AVA, total: 84 }] } },
  { id: "shift-unprovable", what: "a hole was dropped from a row with no totals: nothing can prove which, so every score needs a look",
    reply: J({ tables: [t(["Hole", ...HOLES.slice(0, 9)], [["Par", ...S(F(PAR))], ["Ava", ...drop(S(F(AVA)), 3)]])] }), want: { holes: 9, players: [{ name: "Ava", allUnsure: true }] } },
  { id: "shift-hole-dropped", what: "one hole's score was dropped: the totals prove the other nine, the nine with the gap is left to the golfer",
    reply: J({ tables: [t(WIDE_H, [["Par", ...wide(PAR)], ["Ava", ...drop(wide(AVA), 4)]])] }), want: { holes: 18, players: [{ name: "Ava", scores: AVA.map((s, i) => (i < 9 ? null : s)), unsure: AVA.map((_, i) => i < 9), total: 84 }] } },
  // ---- imperfect reads
  { id: "misread", what: "one digit misread: the card's own totals disagree with the holes",
    reply: J({ tables: [t(WIDE_H, [["Par", ...wide(PAR)], ["Ava", "5", "8", ...wide(AVA).slice(2)]])] }), want: { holes: 18, players: [{ name: "Ava", scores: AVA.map((s, i) => (i === 1 ? 8 : s)), total: 84, notes: [{ part: "out", printed: 42, sum: 44 }, { part: "total", printed: 84, sum: 86 }] }] } },
  { id: "unreadable-cells", what: "two unreadable cells and one hole picked up",
    reply: J({ tables: [t(WIDE_H, [["Par", ...wide(PAR)], ["Ava", ...wide(AVA).map((v, i) => (i === 2 || i === 12 ? "?" : i === 5 ? "X" : v))]])] }),
    want: { holes: 18, players: [{ name: "Ava", scores: AVA.map((s, i) => (i === 2 || i === 11 || i === 5 ? null : s)), unsure: AVA.map((_, i) => i === 2 || i === 11), total: 84 }] } },
  { id: "to-par-row", what: "scores printed against par (+1, E): turned into strokes only because the total proves them",
    reply: J({ tables: [t(WIDE_H, [["Par", ...wide(PAR)], ["Ava", ...F(AVA).map((s, i) => (s === PAR[i] ? "E" : `+${s - PAR[i]}`)), "42", ...B(AVA).map((s, i) => (s === PAR[i + 9] ? "E" : `+${s - PAR[i + 9]}`)), "42", "84"]])] }), want: { holes: 18, players: [{ name: "Ava", scores: AVA, total: 84 }] } },
  { id: "to-par-running", what: "a running score against par is not a hole score",
    reply: J({ tables: [t(["Hole", ...HOLES.slice(0, 9)], [["Par", ...S(F(PAR))], ["Ava", "+1", "+2", "+2", "+3", "+3", "+4", "+5", "+6", "+6"]])] }), want: { holes: 9, players: [{ name: "Ava", allUnsure: true }] } },
  { id: "same-name", what: "two golfers with the same first name stay two golfers",
    reply: J({ tables: [t(["HOLE", ...HOLES.slice(0, 9), "OUT"], [["Sam", ...S(F(AVA)), "42"], ["Sam", ...S(F(BO)), "43"]]), t(["HOLE", ...HOLES.slice(9), "IN"], [["Sam", ...S(B(AVA)), "42"], ["Sam", ...S(B(BO)), "42"]])] }), want: { holes: 18, players: [{ name: "Sam", scores: AVA, total: 84 }, { name: "Sam", scores: BO, total: 85 }] } },
  { id: "extra-rows", what: "points, net, drive and to-par rows are not golfers",
    reply: J({ tables: [t(WIDE_H, [["Par", ...wide(PAR)], ["Blue", ...wide(YDS)], ["Ava", ...wide(AVA)], ["Net", ...wide(AVA.map((s) => s - 1))], ["Points", ...wide(AVA.map(() => 2))], ["Longest drive", ...wide(YDS)], ["+/-", ...wide(AVA.map((s, i) => s - PAR[i]))]])] }), want: { holes: 18, yards: YDS, players: [{ name: "Ava", scores: AVA, total: 84 }] } },
  // ---- totals only
  { id: "results-list", what: "a results list with totals only",
    reply: J({ course: "Harbor Links", tables: [t(["Pos", "Player", "Total", "To Par"], [["1", "Ava Lind", "84", "+12"], ["2", "Bo Hart", "85", "+13"]])], lines: ["18 holes"] }), want: { holes: 18, holeNums: [], players: [{ name: "Ava Lind", total: 84, toPar: 12 }, { name: "Bo Hart", total: 85, toPar: 13 }] } },
  { id: "results-lines", what: "a summary screen: a few lines of text, no table",
    reply: J({ tables: [], lines: ["Round complete", "Total 84 (+12)", "Par 72", "18 Holes"] }), want: { holes: 18, holeNums: [], parTotal: 72, players: [{ name: "", total: 84, toPar: 12 }] } },
  { id: "results-no-length", what: "a total with no word on how many holes: the golfer is asked",
    reply: J({ tables: [], lines: ["Ava Lind 41 (+5)"] }), want: { holes: null, holeNums: [], players: [{ name: "Ava Lind", total: 41, toPar: 5 }] } },
];
