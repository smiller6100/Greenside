// WS-T5 (T4) — match play KNOCKOUT as a tournament event format. PURE (no DOM, storage or network); the
// tournament Durable Object (worker/tourMatch.ts) and the screens (components/tournament/Bracket.tsx) import the
// same functions so the organizer, the golfer and the server never disagree about a match.
//
// Model: each bracket round IS a tournament round (round 1 in the parent object, later rounds in child rounds —
// the T2 machinery, unchanged). A match is a pairing of two golfers inside that round and is decided from their
// tournament cards by the SHARED engines: tourFormats.matchFromCards -> cup.ts computeMatch (net, handicap
// allowance) -> matchStatus.ts ("2 UP", "Dormie", "3&2"). Nothing here keeps a second scoring engine.
//
// What is stored: the seeds (pid order, fixed before the start) and the committee's DECISIONS (concessions,
// extra-hole results, committee rulings). Everything else — who plays whom in round 2, who is through, the live
// state of every match — is recomputed from seeds + decisions + cards, so a correction can never leave a stale
// bracket behind.
import { matchFromCards, seedBracket, nextBracketRound, bracketRounds, bracketRoundName, rng, type BracketMatch } from "./tourFormats";
import type { TourCourse } from "./tournament";
import type { MatchStatus } from "./matchStatus";
import { matchFromSides, foursomesConflicts } from "./tourT6"; // WHS8: foursomesConflicts
import type { TeamBallRes } from "./teamBall"; // WHS8
import { isUnrounded } from "./whs"; // TOUR7 (WHS8: version family)

// ---------------------------------------------------------------- the rule (organizer setting)
export type SeedMode = "handicap" | "entry" | "random" | "manual";
export const SEED_LABEL: Record<SeedMode, string> = { handicap: "By handicap (lowest index is seed 1)", entry: "Entry order", random: "Random draw", manual: "Set by the committee" };
export interface MatchRule {
  allowance: number;              // % of each course handicap before the difference (WHS Appendix C: singles 100%, four-ball 90%)
  method: "low" | "full" | "gross"; // low: strokes off the lowest handicap (standard) · full: each gets full strokes · gross: none
  seeding: SeedMode;
  kind?: "singles" | "fourball" | "foursomes";  // T6 — fourball: better-ball PAIRS; TOUR7 — foursomes: one ball a side (alternate shot)
  selfConcede?: boolean;          // T6 — golfers may concede their own match from their phone (default on; committee can override)
}
export const DEFAULT_MATCH: MatchRule = { allowance: 100, method: "low", seeding: "handicap", kind: "singles", selfConcede: true };
export const MAX_BRACKET = 32;     // T6 — sides (golfers, or pairs in four-ball): five bracket rounds
// WHS Appendix C (src/lib/whs.ts): singles 100%, four-ball 90%, foursomes 50% of the combined team handicap.
export const recommendedMatchAllowance = (kind: "singles" | "fourball" | "foursomes" | undefined) => (kind === "fourball" ? 90 : kind === "foursomes" ? 50 : 100);
export function cleanMatch(raw: any): MatchRule | null {
  if (!raw || typeof raw !== "object") return null;
  const kind = raw.kind === "fourball" ? "fourball" : raw.kind === "foursomes" ? "foursomes" : "singles"; // TOUR7: foursomes
  const a = Number(raw.allowance);
  return {
    allowance: Number.isFinite(a) ? Math.max(0, Math.min(100, Math.round(a))) : recommendedMatchAllowance(kind),
    method: raw.method === "full" || raw.method === "gross" ? raw.method : "low",
    seeding: (["handicap", "entry", "random", "manual"] as SeedMode[]).includes(raw.seeding) ? raw.seeding : "handicap",
    kind, selfConcede: raw.selfConcede !== false,
  };
}

// ---------------------------------------------------------------- seeding
export interface SeedEntry { pid: string; createdAt: number; hcpIndex: number | null }
// Seed order (seed 1 first). Handicap: lowest index first (no index = last), entry order breaks ties.
export function seedOrder(entries: SeedEntry[], mode: SeedMode, seed = 1, manual: string[] = []): string[] {
  const byEntry = [...entries].sort((a, b) => a.createdAt - b.createdAt || a.pid.localeCompare(b.pid));
  if (mode === "entry") return byEntry.map((e) => e.pid);
  if (mode === "random") {
    const r = rng(seed); const a = byEntry.map((e) => e.pid);
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  if (mode === "manual") {
    const set = new Set(byEntry.map((e) => e.pid));
    const head = manual.filter((p, i) => set.has(p) && manual.indexOf(p) === i);
    return [...head, ...byEntry.map((e) => e.pid).filter((p) => !head.includes(p))];
  }
  return [...byEntry].sort((a, b) => (a.hcpIndex ?? 99) - (b.hcpIndex ?? 99) || a.createdAt - b.createdAt).map((e) => e.pid);
}

// ---------------------------------------------------------------- decisions (recorded by the committee)
// concession   the named golfer conceded the match (any time; a walkover before play is a concession too)
// extra-holes  the match was halved over the card and decided by sudden death; `holes` = the hole it ended on (19+)
// committee    any other ruling (e.g. no-show, match could not be played), always with a reason
export type DecisionHow = "concession" | "extra-holes" | "committee";
export interface MatchDecision { how: DecisionHow; winner: string; conceded?: string | null; holes?: number | null; reason?: string | null; at: number; by: string;
  self?: { pid: string; undoUntil: number } | null } // T6 — conceded by a golfer from their phone (revocable by them until undoUntil)
export const DECISION_LABEL: Record<DecisionHow, string> = { concession: "Conceded", "extra-holes": "Extra holes", committee: "Committee decision" };

// ---------------------------------------------------------------- live bracket
export interface MatchCtx {
  course: TourCourse | { pars: (number | null)[] | null; si: (number | null)[] | null; holeNums: number[] } | null;
  scores: Record<string, Record<string, number>>;   // this bracket round's cards
  courseHcp: Record<string, number>;                // per golfer for this round
  sides?: Record<string, string[]>;                 // T6 — four-ball: bracket side id (pair) -> its golfers
  calc?: string;                                    // TOUR7 — the event's locked handicap calculation (src/lib/whs.ts)
  fsRes?: Record<string, Record<string, TeamBallRes>> | null; // WHS8 — foursomes committee resolutions (pairKey -> hole)
}
export interface BracketCell extends BracketMatch {
  id: string;                         // "<round>-<slot>"
  status: MatchStatus | null;         // live/final state from the cards (null: not started / not both known)
  decision: MatchDecision | null;
  needs: "decision" | null;           // halved over the card: extra holes (or a committee ruling) must decide it
  label: string;                      // the result in golf words: "3&2", "2 UP thru 9", "Won at the 20th", "Conceded", "Bye"
  holesPlayed: number;
  conflicts?: { side: "A" | "B"; pids: string[]; hole: number; cards: Record<string, number | null> }[]; // WHS8 — foursomes: partners' cards disagree
}
export interface BracketState { size: number; rounds: number; names: string[]; matches: BracketCell[][]; champion: string | null }

const winnerLabel = (st: MatchStatus) => (st.closedOut ? st.score : st.outcome === "halved" ? "Halved" : st.score);
const ordinal = (n: number) => { const s = ["th", "st", "nd", "rd"], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };

// The whole bracket from seeds + decisions + each played round's cards. `ctx(round)` returns the card context
// for a bracket round (null when that round has not started).
export function computeBracket(o: { seeds: string[]; decisions: Record<string, MatchDecision>; rule: MatchRule; ctx: (round: number) => MatchCtx | null }): BracketState {
  const total = bracketRounds(o.seeds.length);
  const size = 2 ** total;
  const names = Array.from({ length: total }, (_, i) => bracketRoundName(i + 1, total));
  const out: BracketCell[][] = [];
  let prev: BracketMatch[] = seedBracket(o.seeds);
  for (let round = 1; round <= total; round++) {
    const base = round === 1 ? prev : nextBracketRound(prev);
    const c = o.ctx(round);
    const cells: BracketCell[] = base.map((m) => {
      const id = `${round}-${m.slot}`;
      const decision = o.decisions[id] || null;
      const cell: BracketCell = { ...m, round, id, status: null, decision: null, needs: null, label: "", holesPlayed: 0 };
      if (m.bye) { cell.label = "Bye"; return cell; }
      if (!m.a || !m.b) { cell.winner = null; cell.label = ""; return cell; }
      if (c && c.course && c.sides) { // T6 — better-ball pairs (src/lib/tourT6.ts, cup.ts computeMatch "fourball")
        const status = matchFromSides({ course: c.course, a: c.sides[m.a] || [], b: c.sides[m.b] || [], scores: c.scores, courseHcp: c.courseHcp, allowance: o.rule.allowance, method: o.rule.method, kind: o.rule.kind === "foursomes" ? "foursomes" : "fourball", calc: c.calc, fsRes: c.fsRes }); // TOUR7 (WHS8: fsRes)
        cell.status = status; cell.holesPlayed = status.thru;
        if (o.rule.kind === "foursomes") { const cf = foursomesConflicts({ holeNums: c.course.holeNums, a: c.sides[m.a] || [], b: c.sides[m.b] || [], scores: c.scores, fsRes: c.fsRes, calc: c.calc }); if (cf.length) cell.conflicts = cf; } // WHS8
        if (status.phase === "final" && (status.outcome === "A" || status.outcome === "B")) { cell.winner = status.outcome === "A" ? m.a : m.b; cell.label = winnerLabel(status); }
        else if (status.phase === "final") { cell.needs = "decision"; cell.label = "Halved"; }
        else if (status.phase === "live") cell.label = status.thru ? `${status.score} · ${status.detail}` : "";
      } else if (c && c.course) {
        const status = isUnrounded(c.calc)   // TOUR7 (WHS8: whs-2024.1 and later) — versioned; legacy events keep the original singles arithmetic
          ? matchFromSides({ course: c.course, a: [m.a], b: [m.b], scores: c.scores, courseHcp: c.courseHcp, allowance: o.rule.allowance, method: o.rule.method, kind: "singles", calc: c.calc })
          : matchFromCards({ course: c.course, a: { pid: m.a, playingHcp: c.courseHcp[m.a] ?? 0 }, b: { pid: m.b, playingHcp: c.courseHcp[m.b] ?? 0 }, scores: c.scores, allowance: o.rule.allowance, method: o.rule.method }).status;
        cell.status = status; cell.holesPlayed = status.thru;
        if (status.phase === "final" && (status.outcome === "A" || status.outcome === "B")) { cell.winner = status.outcome === "A" ? m.a : m.b; cell.label = winnerLabel(status); }
        else if (status.phase === "final") { cell.needs = "decision"; cell.label = "Halved"; }
        else if (status.phase === "live") cell.label = status.thru ? `${status.score} · ${status.detail}` : "";
      }
      // A recorded decision is the result (a concession may come at any time; extra holes only settle a halve).
      if (decision && (decision.winner === m.a || decision.winner === m.b)) {
        if (decision.how !== "extra-holes" || cell.needs === "decision") {
          cell.decision = decision; cell.winner = decision.winner; cell.needs = null;
          cell.label = decision.how === "extra-holes" ? `Won at the ${ordinal(decision.holes || 19)}` : decision.how === "concession" ? "Conceded" : "Committee decision";
        }
      }
      return cell;
    });
    out.push(cells);
    prev = cells;
  }
  const final = out[out.length - 1]?.[0];
  return { size, rounds: total, names, matches: out, champion: final?.winner ?? null };
}

// Matches of one bracket round that are not decided yet (blocks completing the round).
export function openMatches(b: BracketState, round: number): BracketCell[] {
  return (b.matches[round - 1] || []).filter((m) => !m.bye && !m.winner);
}
// Losers of a bracket round (eliminated once the round is completed).
export function losersOf(b: BracketState, round: number): string[] {
  return (b.matches[round - 1] || []).filter((m) => !m.bye && m.winner && m.a && m.b).map((m) => (m.winner === m.a ? m.b! : m.a!));
}
// Group assignment (pid -> "1".."n") for a bracket round: one group per match, in bracket order; in round 1 each
// bye golfer gets their own group after the matches (they have nothing to play — shown as "Bye").
export function matchGroups(b: BracketState, round: number): Record<string, string> {
  const out: Record<string, string> = {}; let g = 0;
  const ms = b.matches[round - 1] || [];
  for (const m of ms) if (!m.bye && m.a && m.b) { g++; out[m.a] = String(g); out[m.b] = String(g); }
  for (const m of ms) if (m.bye && (m.a || m.b)) { g++; out[(m.a || m.b)!] = String(g); }
  return out;
}
// The match a golfer is in for a round (or null).
export function matchOf(b: BracketState, round: number, pid: string): BracketCell | null {
  return (b.matches[round - 1] || []).find((m) => m.a === pid || m.b === pid) || null;
}
// Where a golfer stands: "Champion", "Runner-up", "Out in the Quarter-finals", "In the Semi-finals".
export function progressOf(b: BracketState, pid: string): string {
  if (b.champion === pid) return "Champion";
  for (let r = 1; r <= b.rounds; r++) {
    const m = matchOf(b, r, pid); if (!m) continue;
    if (m.winner && m.winner !== pid && !m.bye) return r === b.rounds ? "Runner-up" : `Out in the ${b.names[r - 1]}`;
    if (!m.winner) return `In the ${b.names[r - 1]}`;
  }
  return "";
}
