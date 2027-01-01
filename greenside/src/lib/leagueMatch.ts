// League match play — PURE (no I/O, no DOM). The LEAGUE layer only: handicap strokes, the weekly-league points
// scheme, forfeits and pairings. Who won each hole, when the match was decided and the words for it come from the
// ONE shared match-play engine: src/lib/cup.ts `computeMatch` (hole results, close-out, dormie) and
// src/lib/matchStatus.ts `matchStatus` ("AS", "2 UP", "thru 7", "Dormie", "3&2", "1 UP", "Halved") — the same
// engine and wording as the Ryder Cup, so every match-play surface in GS2 reads identically.
//
// League practice implemented (the common weekly-league "points per hole + points for the match" scheme):
//   • Strokes: each golfer's course handicap is multiplied by the season's handicap ALLOWANCE (100% default for
//     singles, 90% default for two-man better ball — the USGA recommendations; 95 / 90 / 85 / 80 % selectable) and
//     the lowest of the golfers in the match plays off zero; the others receive the difference, allocated by
//     stroke index through golf.ts `strokesOn` — the same allocation every GS2 league net score uses.
//   • Singles: lower net wins the hole. Two-man better ball ("fourball"): each side's better net on the hole counts.
//     Equal = halved.
//   • Points: `hole` points per hole won (a halved hole splits them), plus `match` points to the match winner
//     (a halved match splits them). Every hole of the card counts for hole points even after the match is closed
//     out (each hole is its own point contest, as in most weekly leagues); the match result is the engine's
//     close-out ("3&2") or final margin. In better ball both partners receive their side's points.
//   • Holes are played in order: a side's card stops counting at its first unplayed hole.
//   • A match is official only when every card in it is complete over the same holes. A week finalized with only
//     one side complete awards that side the match points by forfeit (no hole points).
import { strokesOn } from "./golf";
import { computeMatch, type MatchResult } from "./cup";
import { matchStatus } from "./matchStatus";

export interface MatchCard { holeNums: number[]; sis: number[]; scores: (number | null)[]; courseHcp: number }
export interface MatchPointsRule { hole: number; match: number }
export const DEFAULT_MATCH_POINTS: MatchPointsRule = { hole: 1, match: 2 };
export type LeagueMatchFormat = "singles" | "fourball";
export const MATCH_ALLOWANCES = [100, 95, 90, 85, 80] as const;
export const defaultAllowance = (f: LeagueMatchFormat | undefined) => (f === "fourball" ? 90 : 100);
export const cleanAllowance = (v: any, f: LeagueMatchFormat | undefined): number => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 50 && n <= 100 ? n : defaultAllowance(f); };
export interface MatchOptions { finalized?: boolean; allowance?: number }

export interface HoleOutcome { num: number; a: number | null; b: number | null; popsA: number; popsB: number; winner: "A" | "B" | "H" | null }
export interface MatchOutcome {
  status: "pending" | "in_progress" | "final" | "forfeit" | "mismatch";
  holes: HoleOutcome[];    // per hole: each side's NET counting score (better ball: the better partner) + strokes received
  up: number;              // + = A up (frozen at the close-out once decided)
  thru: number;            // holes both sides have scored, in order
  closedAt: number | null; // holes played when the match was decided, if before the last hole
  winner: "A" | "B" | "H" | null;
  text: string;            // shared wording: "3&2", "1 UP", "Halved", "2 UP thru 7", "AS thru 3", "W/O", "Not started"
  wonA: number; wonB: number; halved: number;
  pointsA: number; pointsB: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

// Strokes each golfer receives: allowance applied to every course handicap, then the lowest plays off zero.
export function playOff(chs: number[], allowance = 100): number[] {
  const adj = chs.map((c) => Math.round(Math.round(c) * allowance / 100));
  const low = Math.min(...adj);
  return adj.map((x) => x - low);
}
// Singles (back-compatible helper): the higher handicap gets the (allowance-adjusted) difference.
export function matchStrokes(chA: number, chB: number, allowance = 100): { a: number; b: number } {
  const [a, b] = playOff([chA, chB], allowance);
  return { a, b };
}

const sameHoles = (cards: MatchCard[]) => cards.every((c) => c.holeNums.length === cards[0].holeNums.length && c.holeNums.every((n, i) => n === cards[0].holeNums[i]));
// Holes are played in order: a card counts up to (not including) its first unplayed hole.
const inOrder = (scores: (number | null)[]) => { const out: (number | null)[] = []; let gap = false; for (const v of scores) { if (typeof v !== "number") gap = true; out.push(gap ? null : v); } return out; };
const complete = (c: MatchCard | null) => !!c && c.scores.length > 0 && c.scores.every((v) => typeof v === "number");

// Net counting score per hole for a side (one card, or the better of two partners), plus strokes received.
function sideNets(cards: MatchCard[], strokes: number[], sis: number[]): { net: (number | null)[]; pops: number[] } {
  const n = sis.length;
  const nets = cards.map((c, k) => { const sc = inOrder(c.scores); return Array.from({ length: n }, (_, i) => (sc[i] == null ? null : (sc[i] as number) - strokesOn(strokes[k], sis[i], sis))); });
  const net = Array.from({ length: n }, (_, i) => { const v = nets.map((x) => x[i]).filter((x) => x != null) as number[]; return v.length === cards.length ? Math.min(...v) : null; });
  // Better ball: a hole counts once every partner on the side has a score there (league cards are full cards).
  const pops = Array.from({ length: n }, (_, i) => Math.max(...cards.map((_, k) => strokesOn(strokes[k], sis[i], sis))));
  return { net, pops };
}

// Any number of golfers per side (1 = singles, 2 = better ball). Sides are arrays of cards (null = no card).
export function playSides(A: (MatchCard | null)[], B: (MatchCard | null)[], rule: MatchPointsRule = DEFAULT_MATCH_POINTS, opts: MatchOptions = {}): MatchOutcome {
  const empty = (status: MatchOutcome["status"], text: string): MatchOutcome => ({ status, holes: [], up: 0, thru: 0, closedAt: null, winner: null, text, wonA: 0, wonB: 0, halved: 0, pointsA: 0, pointsB: 0 });
  const allIn = (s: (MatchCard | null)[]) => s.length > 0 && s.every((c) => !!c);
  const done = (s: (MatchCard | null)[]) => allIn(s) && s.every(complete);
  if (!allIn(A) || !allIn(B)) {
    // Forfeit only once the week is final and the present side finished their cards.
    if (opts.finalized && done(A) !== done(B)) {
      const o = empty("forfeit", "W/O"); o.winner = done(A) ? "A" : "B";
      if (o.winner === "A") o.pointsA = rule.match; else o.pointsB = rule.match;
      return o;
    }
    return empty("pending", "Awaiting cards");
  }
  const ca = A as MatchCard[], cb = B as MatchCard[];
  if (!sameHoles([...ca, ...cb])) return empty("mismatch", "Cards are on different holes");
  const sis = ca[0].holeNums.map((_, i) => ca[0].sis[i] ?? cb[0].sis[i] ?? 18);
  const strokes = playOff([...ca, ...cb].map((c) => c.courseHcp), opts.allowance ?? 100);
  const sA = sideNets(ca, strokes.slice(0, ca.length), sis), sB = sideNets(cb, strokes.slice(ca.length), sis);
  // ONE engine: hole results, close-out and status come from the shared match-play engine (nets already applied).
  const eng: MatchResult = computeMatch({ format: "singles", method: "gross", sideA: [{ id: "A", hcp: 0 }], sideB: [{ id: "B", hcp: 0 }], gross: { A: sA.net, B: sB.net }, course: { pars: sis.map(() => 4), sis } });
  const ms = matchStatus(eng);
  const holes: HoleOutcome[] = ca[0].holeNums.map((num, i) => {
    const r = eng.holeResults[i];
    return { num, a: sA.net[i] == null ? null : (sA.net[i] as number) + sA.pops[i], b: sB.net[i] == null ? null : (sB.net[i] as number) + sB.pops[i], popsA: sA.pops[i], popsB: sB.pops[i], winner: r === "A" ? "A" : r === "B" ? "B" : r === "halve" ? "H" : null };
  });
  // In-order play: `thru` = consecutive holes with a result for both sides.
  let thru = 0; while (thru < holes.length && holes[thru].winner) thru++;
  const wonA = eng.holeResults.filter((r) => r === "A").length, wonB = eng.holeResults.filter((r) => r === "B").length, halved = eng.holeResults.filter((r) => r === "halve").length;
  const final = done(ca) && done(cb) && thru === holes.length;
  const winner: MatchOutcome["winner"] = final ? (ms.outcome === "A" ? "A" : ms.outcome === "B" ? "B" : "H") : null;
  let pointsA = 0, pointsB = 0;
  if (final) {
    pointsA = wonA * rule.hole + halved * rule.hole / 2; pointsB = wonB * rule.hole + halved * rule.hole / 2;
    if (winner === "A") pointsA += rule.match; else if (winner === "B") pointsB += rule.match; else { pointsA += rule.match / 2; pointsB += rule.match / 2; }
  }
  const up = ms.leader === "A" ? ms.margin : ms.leader === "B" ? -ms.margin : 0;
  const closedAt = ms.closedOut ? holes.length - ms.remaining : null;
  const text = ms.phase === "upcoming" ? "Not started" : ms.phase === "final" ? ms.score : `${ms.score} thru ${ms.thru}${ms.dormie ? " · Dormie" : ""}`;
  return { status: final ? "final" : "in_progress", holes, up, thru, closedAt, winner, text, wonA, wonB, halved, pointsA: r2(pointsA), pointsB: r2(pointsB) };
}

// Singles (one card a side) — the original API, kept for callers and tests.
export function playMatch(A: MatchCard | null, B: MatchCard | null, rule: MatchPointsRule = DEFAULT_MATCH_POINTS, opts: MatchOptions = {}): MatchOutcome {
  return playSides([A], [B], rule, opts);
}

// A weekly pairing. Singles: a v b. Two-man better ball: a + a2 v b + b2 (partners optional = singles).
export interface Pairing { a: string; b: string; a2?: string; b2?: string }
export const sideA = (p: Pairing) => (p.a2 ? [p.a, p.a2] : [p.a]);
export const sideB = (p: Pairing) => (p.b2 ? [p.b, p.b2] : [p.b]);

// Weekly pairings in the order given (e.g. standings order within a flight). Singles: 1v2, 3v4, ...
// Better ball: in each block of four, 1+4 v 2+3 (balanced sides). Golfers left over get no match that week.
export function autoPairs(ids: string[], format: LeagueMatchFormat = "singles"): Pairing[] {
  const out: Pairing[] = [];
  if (format === "fourball") { for (let i = 0; i + 3 < ids.length; i += 4) out.push({ a: ids[i], a2: ids[i + 3], b: ids[i + 1], b2: ids[i + 2] }); return out; }
  for (let i = 0; i + 1 < ids.length; i += 2) out.push({ a: ids[i], b: ids[i + 1] });
  return out;
}

// Pairings validation: distinct golfers, each in at most one match, all on the allowed list; better ball needs
// both partners on both sides, singles none.
export function cleanPairings(raw: any, allowed: Set<string>, format: LeagueMatchFormat = "singles"): Pairing[] | { error: string } {
  if (!Array.isArray(raw)) return { error: "Pairings must be a list" };
  const seen = new Set<string>(); const out: Pairing[] = [];
  for (const p of raw.slice(0, 60)) {
    const a = String(p?.a || ""), b = String(p?.b || ""), a2 = String(p?.a2 || ""), b2 = String(p?.b2 || "");
    const team = format === "fourball";
    const ids = team ? [a, a2, b, b2] : [a, b];
    if (ids.some((x) => !x) || new Set(ids).size !== ids.length) return { error: team ? "Each match needs four different golfers (two a side)" : "Each match needs two different golfers" };
    if (!team && (a2 || b2)) return { error: "Partners are only for better-ball matches" };
    if (ids.some((x) => !allowed.has(x))) return { error: "Pair golfers from the roster" };
    if (ids.some((x) => seen.has(x))) return { error: "A golfer can only play one match a week" };
    ids.forEach((x) => seen.add(x)); out.push(team ? { a, a2, b, b2 } : { a, b });
  }
  return out;
}
