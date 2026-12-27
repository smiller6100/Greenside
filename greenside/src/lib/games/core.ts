// GAMES9 — shared types and helpers for the golf game catalog. PURE (no DOM, storage or network); imported by the
// SPA, the Worker and the tests alike.
//
// Every engine in src/lib/games takes the same input:
//   cards      { holes: [{num, par, si}] in play order, players: [{id, name}], scores: pid -> holeNum -> gross,
//                teams?: pid[][] (sides / teams), extra?: game-specific input (wolf picks, bbb awards, contests,
//                team-ball scores) }
//   handicaps  pid -> Course Handicap FOR THE HOLES BEING PLAYED (unrounded allowed; null = no handicap = plays off
//                scratch and is flagged provisional). The allowance in the game's config is applied to it:
//                Playing Handicap = round(CH x allowance), .5 away from zero (Rule 6.2a, src/lib/whs.ts roundWHS).
//   Strokes are allocated by stroke-index RANK over the holes on the card (src/lib/cup.ts allocateStrokes): on 18
//   holes this is exactly golf.ts strokesOn; on 9 holes the lowest-ranked SIs of the nine receive the strokes (the
//   WHS 9-hole convention), and plus handicaps give strokes back from the highest-ranked hole.
// and returns one GameResult shape (rows ranked best first, optional match lines / per-hole notes) so a single
// GameBoard renders every game.
import { allocateStrokes } from "../cup.ts";
import { roundWHS } from "../whs.ts";

export type Family = "individual" | "match" | "team" | "side";
export type Context = "everyday" | "outing" | "league" | "tournament" | "cup";
export interface CardHole { num: number; par: number; si: number }
export interface CardPlayer { id: string; name: string }
export interface GameCards {
  holes: CardHole[];
  players: CardPlayer[];
  scores: Record<string, Record<string, number>>;
  teams?: string[][] | null;
  // Tee categories — pid -> that golfer's own rows (their tee / category), aligned to `holes`. Absent = `holes`.
  playerHoles?: Record<string, CardHole[]> | null;
  extra?: {
    wolf?: Record<string, string>;                                             // holeNum -> partner pid | "lone"
    bbb?: Record<string, { bingo?: string; bango?: string; bongo?: string }>;  // holeNum -> winners
    contests?: { ctp?: Record<string, { id: string; dist: number }>; long?: Record<string, { id: string; dist: number }> };
    teamScores?: Record<string, Record<string, number>>;                       // team index ("0","1"...) -> holeNum -> team ball
  } | null;
}
export type Handicaps = Record<string, number | null | undefined>;

export interface ResultRow {
  key: string;              // pid, or "t0".."tn" for a team / side
  name: string;
  members?: string[];       // pids (teams / sides)
  value: number;            // the ranking number (strokes to par, points, holes up...)
  display: string;          // "−3", "34 pts", "2 up", "1½"
  detail?: string;          // "Thru 12 · PH 14"
  thru: number;
  pos: number | null;       // null = not started / not ranked
  posLabel: string;         // "1", "T2", "–"
  provisional?: boolean;    // a player without a handicap in a net game
}
export interface ResultLine { label: string; status: string; leader: string | null; m?: LineMatch }
/** P15-A — the same match as numbers, for the one-line standing on the hole view. lo..hi are positions on the card. */
export interface LineMatch { a: string[]; b: string[]; lo: number; hi: number; up: number; thru: number; done: boolean; won?: string; dormie?: boolean }
export interface GameResult {
  gameId: string;
  ok: boolean;
  problem?: string;                       // why the game cannot be scored with these cards ("needs exactly 4 golfers")
  better: "low" | "high";
  rows: ResultRow[];
  lines?: ResultLine[];                   // match segments (Nassau front/back/overall, round-robin pairings...)
  holes?: { num: number; note: string; winner: string | null }[]; // per-hole notes (skins, contests)
  playing: Record<string, number>;        // pid -> Playing Handicap used (or strokes received in match play)
  allowanceText: string;                  // "Net at 95% of Course Handicap" — shown with the result
  tieText: string;                        // how ties were handled
  complete: boolean;                      // every hole of the card is scored for everyone the game needs
}

// ---------------------------------------------------------------- helpers
export const holeVal = (cards: GameCards, pid: string, num: number): number | null => {
  const v = Number(cards.scores?.[pid]?.[num]);
  return Number.isInteger(v) && v >= 1 && v <= 30 ? v : null;
};
export const playingHcp = (ch: number | null | undefined, pct: number): number => (ch == null || !Number.isFinite(Number(ch)) ? 0 : roundWHS(Number(ch) * pct / 100));
// pid -> holeNum -> strokes received, for a given number of strokes.
export function strokeMap(strokes: number, holes: CardHole[]): Record<number, number> {
  const arr = allocateStrokes(strokes, holes.map((h) => h.si));
  const out: Record<number, number> = {};
  holes.forEach((h, i) => { out[h.num] = arr[i] || 0; });
  return out;
}
/** The rows THIS golfer is scored on (their tee / category), else the card's own. Always aligned to cards.holes. */
export function holesOf(cards: GameCards, pid: string): CardHole[] {
  const hs = cards.playerHoles?.[pid], base = cards.holes || [];
  return Array.isArray(hs) && hs.length === base.length && hs.every((h, i) => h && h.num === base[i].num) ? hs : base;
}
export const fmtToPar = (n: number) => (n === 0 ? "E" : n > 0 ? `+${n}` : `\u2212${-n}`);
export const fmtPts = (n: number): string => {
  const r = Math.round(n * 100) / 100;
  if (r < 0) return `\u2212${fmtPts(-r)}`;
  if (Number.isInteger(r)) return String(r);
  const f = Math.floor(r);
  return Math.abs(r - f - 0.5) < 1e-9 ? `${f || ""}\u00bd` : String(r);
};
export const fmtSigned = (n: number) => (n > 0 ? `+${fmtPts(n)}` : n < 0 ? fmtPts(n) : "0");

// Rank rows (ties share a position, "T" prefix). Rows with thru 0 are unranked and listed last.
export function rankRows(rows: ResultRow[], better: "low" | "high", tieKey?: (r: ResultRow) => number[]): ResultRow[] {
  const started = rows.filter((r) => r.thru > 0), idle = rows.filter((r) => r.thru === 0);
  const cmpV = (a: ResultRow, b: ResultRow) => (better === "low" ? a.value - b.value : b.value - a.value);
  const cmpT = (a: ResultRow, b: ResultRow) => {
    if (!tieKey) return 0;
    const ka = tieKey(a), kb = tieKey(b);
    for (let i = 0; i < Math.max(ka.length, kb.length); i++) { const d = better === "low" ? (ka[i] ?? 0) - (kb[i] ?? 0) : (kb[i] ?? 0) - (ka[i] ?? 0); if (d) return d; }
    return 0;
  };
  started.sort((a, b) => cmpV(a, b) || cmpT(a, b) || a.name.localeCompare(b.name));
  started.forEach((r, i) => {
    const p = started[i - 1];
    r.pos = i > 0 && cmpV(p, r) === 0 && cmpT(p, r) === 0 ? p.pos : i + 1;
  });
  for (const r of started) r.posLabel = (started.filter((x) => x.pos === r.pos).length > 1 ? "T" : "") + r.pos;
  for (const r of idle) { r.pos = null; r.posLabel = "\u2013"; }
  return [...started, ...idle.sort((a, b) => a.name.localeCompare(b.name))];
}

export const nameOf = (cards: GameCards, pid: string) => cards.players.find((p) => p.id === pid)?.name || "?";
export const teamLabel = (cards: GameCards, pids: string[]) => pids.map((p) => { const n = nameOf(cards, p).trim().split(/\s+/); return n[0] || "?"; }).join(" & ");

// Default teams: the configured teams when every pid is on the card, else consecutive blocks of `size`.
export function teamsOf(cards: GameCards, size: number): string[][] {
  const ids = cards.players.map((p) => p.id);
  const t = Array.isArray(cards.teams) ? cards.teams.map((x) => (Array.isArray(x) ? x.filter((p) => ids.includes(p)) : [])).filter((x) => x.length) : [];
  const used = new Set(t.flat());
  if (t.length && used.size === t.flat().length && used.size === ids.length) return t;
  const out: string[][] = [];
  for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size));
  return out;
}

export function failed(gameId: string, better: "low" | "high", problem: string): GameResult {
  return { gameId, ok: false, problem, better, rows: [], playing: {}, allowanceText: "", tieText: "", complete: false };
}
export function pctText(pct: number[], hasHcp: boolean): string {
  if (!hasHcp) return "Gross: no handicap strokes";
  return pct.length > 1 ? `Team handicap ${pct.map((p) => `${p}%`).join(" / ")} of Course Handicaps (lowest first)` : `${pct[0]}% of Course Handicap`;
}
