// League match play — PURE individual net match-play scoring (no I/O, no DOM).
//
// UNIFICATION NOTE: another workstream is building a shared `src/lib/matchStatus.ts` for the Ryder Cup. That
// module did not exist in this tree when league match play was built, so the hole-by-hole match logic lives here
// with the SAME vocabulary (holes up, thru, dormie, "3 & 2", "1 UP", "AS"). When matchStatus.ts lands, replace
// `holeByHole` + `matchStatusText` below with it and keep only the league points layer (`matchPoints`).
//
// League practice implemented (the common weekly-league "points per hole + points for the match" scheme):
//   • Strokes: the higher course handicap receives the FULL difference (USGA match-play allowance 100%), allocated
//     by stroke index through golf.ts `strokesOn` — the same allocation every GS2 net score uses.
//   • Each hole: lower net score wins the hole; equal = halved.
//   • Points: `hole` points per hole won (a halved hole splits them), plus `match` points to the match winner
//     (a halved match splits them). Every hole of the card counts for hole points even after the match is closed
//     out (each hole is its own point contest, as in most weekly leagues); the match result is the closed-out
//     status ("3 & 2") or the final margin.
//   • A match is official only when both cards are complete over the same holes. A week finalized with only one
//     side's card complete awards that side the match points by forfeit (no hole points).
import { strokesOn } from "./golf";

export interface MatchCard { holeNums: number[]; sis: number[]; scores: (number | null)[]; courseHcp: number }
export interface MatchPointsRule { hole: number; match: number }
export const DEFAULT_MATCH_POINTS: MatchPointsRule = { hole: 1, match: 2 };

export interface HoleOutcome { num: number; a: number | null; b: number | null; popsA: number; popsB: number; winner: "A" | "B" | "H" | null }
export interface MatchOutcome {
  status: "pending" | "in_progress" | "final" | "forfeit" | "mismatch";
  holes: HoleOutcome[];
  up: number;              // + = A up, - = B up (after the holes both have played)
  thru: number;            // holes both sides have scored, in order
  closedAt: number | null; // hole index (1-based count) at which the match was decided, if before the last hole
  winner: "A" | "B" | "H" | null;
  text: string;            // "3 & 2", "1 UP", "AS", "2 UP thru 7", "W/O"
  wonA: number; wonB: number; halved: number;
  pointsA: number; pointsB: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

// Strokes each side receives: the higher course handicap gets the full difference.
export function matchStrokes(chA: number, chB: number): { a: number; b: number } {
  const d = Math.abs(Math.round(chA) - Math.round(chB));
  return chA > chB ? { a: d, b: 0 } : { a: 0, b: d };
}

export function holeByHole(A: MatchCard, B: MatchCard): HoleOutcome[] | null {
  if (A.holeNums.length !== B.holeNums.length || A.holeNums.some((n, i) => n !== B.holeNums[i])) return null;
  const st = matchStrokes(A.courseHcp, B.courseHcp);
  return A.holeNums.map((num, i) => {
    const si = A.sis[i] ?? B.sis[i] ?? 18;
    const popsA = strokesOn(st.a, si), popsB = strokesOn(st.b, si);
    const a = A.scores[i], b = B.scores[i];
    let winner: HoleOutcome["winner"] = null;
    if (typeof a === "number" && typeof b === "number") { const na = a - popsA, nb = b - popsB; winner = na < nb ? "A" : nb < na ? "B" : "H"; }
    return { num, a: typeof a === "number" ? a : null, b: typeof b === "number" ? b : null, popsA, popsB, winner };
  });
}

export function matchStatusText(up: number, thru: number, total: number, closedAt: number | null): string {
  if (closedAt != null) { const left = total - closedAt; return left > 0 ? `${Math.abs(up)} & ${left}` : `${Math.abs(up)} UP`; }
  if (thru === 0) return "Not started";
  if (thru < total) return up === 0 ? `AS thru ${thru}` : `${Math.abs(up)} UP thru ${thru}`;
  return up === 0 ? "AS" : `${Math.abs(up)} UP`;
}

export function playMatch(A: MatchCard | null, B: MatchCard | null, rule: MatchPointsRule = DEFAULT_MATCH_POINTS, opts: { finalized?: boolean } = {}): MatchOutcome {
  const empty = (status: MatchOutcome["status"], text: string): MatchOutcome => ({ status, holes: [], up: 0, thru: 0, closedAt: null, winner: null, text, wonA: 0, wonB: 0, halved: 0, pointsA: 0, pointsB: 0 });
  const complete = (c: MatchCard | null) => !!c && c.scores.length > 0 && c.scores.every((v) => typeof v === "number");
  if (!A || !B) {
    // Forfeit only once the week is final and the present side finished their card.
    if (opts.finalized && (complete(A) !== complete(B))) {
      const o = empty("forfeit", "W/O"); o.winner = complete(A) ? "A" : "B";
      if (o.winner === "A") o.pointsA = rule.match; else o.pointsB = rule.match;
      return o;
    }
    return empty("pending", "Awaiting cards");
  }
  const holes = holeByHole(A, B);
  if (!holes) return empty("mismatch", "Cards are on different holes");
  let up = 0, thru = 0, closedAt: number | null = null, wonA = 0, wonB = 0, halved = 0;
  const total = holes.length;
  for (let i = 0; i < total; i++) {
    const h = holes[i]; if (!h.winner) break; // in order: stop at the first hole not yet played by both
    thru = i + 1;
    if (h.winner === "A") { wonA++; up++; } else if (h.winner === "B") { wonB++; up--; } else halved++;
    if (closedAt == null && Math.abs(up) > total - thru) closedAt = thru;
  }
  // Holes after the close-out still count for hole points; the match margin is frozen at the close-out.
  const upAtClose = (() => { if (closedAt == null) return up; let u = 0; for (let i = 0; i < closedAt; i++) u += holes[i].winner === "A" ? 1 : holes[i].winner === "B" ? -1 : 0; return u; })();
  const final = thru === total && complete(A) && complete(B);
  const winner: MatchOutcome["winner"] = final ? (upAtClose > 0 ? "A" : upAtClose < 0 ? "B" : "H") : null;
  let pointsA = 0, pointsB = 0;
  if (final) {
    pointsA = wonA * rule.hole + halved * rule.hole / 2; pointsB = wonB * rule.hole + halved * rule.hole / 2;
    if (winner === "A") pointsA += rule.match; else if (winner === "B") pointsB += rule.match; else { pointsA += rule.match / 2; pointsB += rule.match / 2; }
  }
  return { status: final ? "final" : "in_progress", holes, up: upAtClose, thru, closedAt, winner, text: matchStatusText(upAtClose, thru, total, closedAt), wonA, wonB, halved, pointsA: r2(pointsA), pointsB: r2(pointsB) };
}

// Weekly pairings: pair members in the order given (e.g. standings order within a flight): 1v2, 3v4, ...
// An odd member out gets no match that week.
export function autoPairs(ids: string[]): { a: string; b: string }[] {
  const out: { a: string; b: string }[] = [];
  for (let i = 0; i + 1 < ids.length; i += 2) out.push({ a: ids[i], b: ids[i + 1] });
  return out;
}

// Pairings validation: distinct members, each in at most one match, both on the allowed list.
export function cleanPairings(raw: any, allowed: Set<string>): { a: string; b: string }[] | { error: string } {
  if (!Array.isArray(raw)) return { error: "Pairings must be a list" };
  const seen = new Set<string>(); const out: { a: string; b: string }[] = [];
  for (const p of raw.slice(0, 60)) {
    const a = String(p?.a || ""), b = String(p?.b || "");
    if (!a || !b || a === b) return { error: "Each match needs two different golfers" };
    if (!allowed.has(a) || !allowed.has(b)) return { error: "Pair golfers from the roster" };
    if (seen.has(a) || seen.has(b)) return { error: "A golfer can only play one match a week" };
    seen.add(a); seen.add(b); out.push({ a, b });
  }
  return out;
}
