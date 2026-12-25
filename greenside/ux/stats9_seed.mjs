// STATS9 — a seeded personal history for the Stats screenshots / partial-round checks (shared by ux/stats9_app_test.mjs).
// Wanaki 18 (par 72). Rounds: two complete 18s, one complete 9, the owner's 8-hole partial (ended), one round with an
// unresolved entry (putts above strokes on hole 7), older 18s for the trend.
const DAY = 86400000;
export const PARS = [4, 4, 3, 5, 4, 3, 4, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4];
export const course = PARS.map((par, i) => ({ num: i + 1, par, yards: par === 3 ? 165 : par === 5 ? 520 : 390, si: i + 1 }));
const sc = (arr) => Object.fromEntries(arr.map((v, i) => [i + 1, v]).filter(([, v]) => v != null));
const st = (fw, putts) => Object.fromEntries(PARS.map((par, i) => { const c = {}; const f = fw[i]; if (f === "H") c.fir = true; else if (f === "L") { c.fir = false; c.fwMiss = "L"; } else if (f === "R") { c.fir = false; c.fwMiss = "R"; } else if (f === "M") c.fir = false; if (putts && putts[i] != null) c.putts = putts[i]; return [i + 1, c]; }).filter(([, c]) => Object.keys(c).length));
const rec = (code, daysAgo, scores, stats, extra = {}) => ({ code, me: "p1", name: "Wanaki Golf Course", courseName: "Wanaki Golf Course", course, players: [{ id: "p1", name: "Sam Rivera" }], scores: { p1: scores }, stats: { p1: stats },
  source: "casual", env: "prod", eventId: "-", teamMode: null, endedAt: Date.now() - daysAgo * DAY, savedAt: Date.now() - daysAgo * DAY, ...extra });
const P2 = [2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 2, 2, 3, 2, 2, 2, 2, 1];
export function seedRounds() {
  return [
    rec("S9A", 3, sc([5, 4, 3, 6, 5, 4, 4, 5, 5, 4, 3, 5, 6, 4, 5, 3, 5, 4]), st(["H", "L", "", "H", "R", "", "H", "H", "L", "H", "", "R", "H", "H", "M", "", "H", "H"], P2)),
    rec("S9B", 12, sc([4, 5, 4, 5, 4, 3, 5, 6, 4, 5, 4, 4, 5, 5, 4, 3, 6, 5]), st(["H", "H", "", "R", "L", "", "H", "", "H", "L", "", "H", "H", "R", "H", "", "H", "L"], P2)),
    rec("S9NINE", 20, sc([5, 4, 3, 5, 5, 3, 4, 6, 4]), st(["L", "H", "", "H", "H", "", "R", "H", "H"], P2.slice(0, 9))),
    // The owner's case: 8 holes, ended early, +1 — must never appear as a "best round".
    rec("S9EIGHT", 1, sc([4, 4, 3, 5, 5, 3, 4, 5]), st(["H", "L", "", "H", "R", "", "H", "H"], [2, 2, 2, 2, 2, 2, 2, 2])),
    // An unresolved entry: hole 7 has 3 putts but 2 strokes (left out of every stat until fixed).
    rec("S9BAD", 30, sc([5, 5, 4, 6, 5, 4, 2, 6, 5, 5, 4, 5, 6, 5, 5, 4, 6, 5]), st(["H", "R", "", "L", "H", "", "H", "R", "H", "H", "", "L", "H", "R", "H", "", "H", "H"], [2, 2, 2, 2, 2, 2, 3, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2])),
    rec("S9OLD1", 60, sc([6, 5, 4, 6, 5, 4, 5, 6, 5, 5, 4, 5, 6, 5, 5, 4, 6, 5]), st(["H", "L", "", "L", "H", "", "R", "H", "L", "H", "", "H", "L", "H", "R", "", "H", "L"], P2)),
    rec("S9OLD2", 45, sc([5, 5, 4, 5, 5, 3, 5, 6, 5, 4, 4, 5, 5, 5, 4, 3, 6, 5]), st(["H", "H", "", "L", "H", "", "R", "H", "H", "L", "", "H", "H", "M", "H", "", "R", "H"], P2)),
  ];
}
