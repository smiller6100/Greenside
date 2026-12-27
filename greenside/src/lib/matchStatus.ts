// Match-play STATUS language — pure, deterministic, unit-tested (worker/cup_matchstatus_test.mjs).
//
// The scoring engine (src/lib/cup.ts computeMatch) decides who won each hole and banks points. This
// module turns an engine result into the words golfers actually use on a match-play board, in one
// place, so every surface (Cup hub, match cards, scoreboard, the live match header, and any future
// competition that reuses match play) speaks identically:
//
//   AS · 2 UP · 2 DOWN · thru 7 · 3 to play · Dormie · Won 3&2 · Lost 3&2 · Won 1 UP · Halved
//   Nassau: Front / Back / Overall, each with its own status
//
// It never reads or shows stroke totals — match play is decided by holes won, and mixing the two
// ("+3", "E", "72") on a match board is the classic confusion this module exists to prevent.
// Formats: Singles, Four-Ball (better ball), Foursomes (alternate shot) and Scramble all reduce to
// one side-vs-side hole result per hole in the engine, so they share these rules; the format only
// changes the descriptor (formatInfo) and who is named on each side.
import type { MatchResult, Side, SegResult } from "./cup";

export type MatchPhase = "upcoming" | "live" | "final";
export type Tone = "idle" | "up" | "down" | "even" | "won" | "lost" | "halved";

export interface MatchStatus {
  phase: MatchPhase;
  /** Leader right now (live) or the winner (final). null = all square / halved / not started. */
  leader: Side | null;
  /** Winner of a finished match; "halved" for a tie; null while not final. */
  outcome: Side | "halved" | null;
  /** Holes up. For a closed-out match this is the margin at the moment it was clinched. */
  margin: number;
  /** Holes with a result for both sides. */
  thru: number;
  holesTotal: number;
  /** Holes left to play (at the moment of decision for a closed-out match). */
  remaining: number;
  dormie: boolean;
  /** Won before the last hole ("3&2"). */
  closedOut: boolean;
  /** Neutral score, no team names: "AS", "2 UP", "3&2", "1 UP", "Halved", "—". Nassau: "2–1". */
  score: string;
  /** Supporting line: "thru 7", "Dormie · thru 15", "Final", "Not started", "Final · 18 holes". */
  detail: string;
  /** Nassau only: front / back / overall segments, each independently described. */
  nassau?: { key: "front" | "back" | "total"; label: string; status: SegmentStatus }[];
  points: { A: number; B: number };
  projected: { A: number; B: number };
  /** CUP9: the match ended off the course — conceded by a side, or stopped at the Cup's finalize and decided by policy. */
  how?: "conceded" | "stopped-halved" | "stopped-asis";
  /** Under way, but a golfer has no handicap yet: no score to show. */
  waiting?: true;
}

export interface SegmentStatus {
  leader: Side | null;
  margin: number;
  complete: boolean;
  started: boolean;
  tiedBySI: boolean;
  score: string; // "AS", "2 UP", "Won", "—"
}

// Walk the hole results in course order and find where (if anywhere) the match was clinched.
// Mirrors computeMatch exactly (it counts holes in index order and freezes the decision the first
// time the lead exceeds the holes remaining) so the two never disagree.
function decision(holeResults: (Side | "halve" | null)[]) {
  const n = holeResults.length;
  let up = 0, played = 0;
  let decided = false, decUp = 0, decRem = 0;
  for (let h = 0; h < n; h++) {
    const r = holeResults[h];
    if (r == null) continue;
    played++;
    if (r === "A") up++; else if (r === "B") up--;
    if (!decided && Math.abs(up) > n - played) { decided = true; decUp = up; decRem = n - played; }
  }
  return { up, played, decided, decUp, decRem, n };
}

export function segmentStatus(r: SegResult): SegmentStatus {
  const margin = Math.abs(r.a - r.b);
  const started = r.played > 0;
  let score = "—";
  if (started) score = r.complete ? (r.winner ? "Won" : "Halved") : margin === 0 ? "AS" : `${margin} UP`;
  return { leader: started ? (r.a > r.b ? "A" : r.b > r.a ? "B" : r.complete ? r.winner : null) : null, margin, complete: r.complete, started, tiedBySI: r.tiedBySI, score };
}

const half = (x: number) => (Number.isInteger(x) ? `${x}` : `${Math.floor(x) || ""}½`);
/** Cup/match points with a proper half glyph: 0, ½, 1, 4½. */
export function formatPoints(x: number): string { return half(Math.round(x * 2) / 2); }

export function matchStatus(r: MatchResult): MatchStatus {
  const d = decision(r.holeResults || []);
  const holesTotal = r.holesTotal || d.n;
  const thru = r.holesPlayed;
  const base = { points: r.points, projected: r.projected, holesTotal, thru, ...(r.how ? { how: r.how } : {}) };

  if (r.waiting && thru > 0) return { ...base, phase: "live", leader: null, outcome: null, margin: 0, remaining: holesTotal - thru, dormie: false, closedOut: false, waiting: true, score: "Handicap needed", detail: `thru ${thru}` };

  if (r.scoring === "nassau" && r.segments) {
    const nassau = r.segments.map((s) => ({ key: s.key, label: s.key === "total" ? "Overall" : s.label, status: segmentStatus(s.result) }));
    const phase: MatchPhase = thru === 0 ? "upcoming" : r.final ? "final" : "live";
    const pts = r.final ? r.points : r.projected;
    const outcome: MatchStatus["outcome"] = r.final ? (pts.A > pts.B ? "A" : pts.B > pts.A ? "B" : "halved") : null;
    const leader: Side | null = pts.A > pts.B ? "A" : pts.B > pts.A ? "B" : null;
    return {
      ...base, phase, leader: thru ? leader : null, outcome,
      margin: Math.abs(d.up), remaining: holesTotal - thru, dormie: false, closedOut: false,
      score: thru ? `${formatPoints(pts.A)}–${formatPoints(pts.B)}` : "—",
      detail: phase === "upcoming" ? "Not started" : phase === "final" ? "Final · Nassau" : `Nassau · thru ${thru}`,
      nassau,
    };
  }

  // CUP9 — conceded / stopped matches (one-point match play; Nassau above already folds them into its segments).
  if (r.how === "conceded") {
    const w: Side = r.points.A > r.points.B ? "A" : "B";
    return { ...base, phase: "final", leader: w, outcome: w, margin: Math.abs(d.up), remaining: holesTotal - thru, dormie: false, closedOut: false, score: "by concession", detail: `Final · conceded after ${thru}` };
  }
  if (r.how === "stopped-halved" || r.how === "stopped-asis") {
    const w: Side | null = r.points.A > r.points.B ? "A" : r.points.B > r.points.A ? "B" : null;
    return { ...base, phase: "final", leader: w, outcome: w || "halved", margin: Math.abs(d.up), remaining: holesTotal - thru, dormie: false, closedOut: false, score: w ? `${Math.abs(d.up)} UP` : "Halved", detail: `Final · stopped after ${thru} of ${holesTotal}` };
  }
  if (thru === 0) {
    return { ...base, phase: "upcoming", leader: null, outcome: null, margin: 0, remaining: holesTotal, dormie: false, closedOut: false, score: "—", detail: "Not started" };
  }
  if (d.decided) {
    const leader: Side = d.decUp > 0 ? "A" : "B";
    const margin = Math.abs(d.decUp);
    // Won on the final hole reads "1 UP" / "2 UP"; won early reads "3&2".
    const closedOut = d.decRem > 0;
    return { ...base, phase: "final", leader, outcome: leader, margin, remaining: d.decRem, dormie: false, closedOut, score: closedOut ? `${margin}&${d.decRem}` : `${margin} UP`, detail: "Final" };
  }
  if (r.final) { // every hole played, never closed out → won by the final margin, or halved
    const margin = Math.abs(d.up);
    const leader: Side | null = d.up > 0 ? "A" : d.up < 0 ? "B" : null;
    return { ...base, phase: "final", leader, outcome: leader || "halved", margin, remaining: 0, dormie: false, closedOut: false, score: leader ? `${margin} UP` : "Halved", detail: "Final" };
  }
  const margin = Math.abs(d.up);
  const leader: Side | null = d.up > 0 ? "A" : d.up < 0 ? "B" : null;
  const remaining = holesTotal - thru;
  const dormie = margin > 0 && margin === remaining;
  return { ...base, phase: "live", leader, outcome: null, margin, remaining, dormie, closedOut: false, score: margin === 0 ? "AS" : `${margin} UP`, detail: dormie ? `Dormie · thru ${thru}` : `thru ${thru}` };
}

/** The status from one side's point of view: "2 UP", "2 DOWN", "AS", "Won 3&2", "Lost 1 UP", "Halved". */
export function fromSide(st: MatchStatus, side: Side): { text: string; tone: Tone } {
  if (st.phase === "upcoming") return { text: "Not started", tone: "idle" };
  if (st.waiting) return { text: st.score, tone: "idle" };
  if (st.nassau) {
    const pts = st.phase === "final" ? st.points : st.projected;
    const mine = pts[side], theirs = pts[side === "A" ? "B" : "A"];
    const txt = `${formatPoints(mine)}–${formatPoints(theirs)}`;
    if (st.phase === "final") return { text: mine > theirs ? `Won ${txt}` : mine < theirs ? `Lost ${txt}` : `Halved ${txt}`, tone: mine > theirs ? "won" : mine < theirs ? "lost" : "halved" };
    return { text: txt, tone: mine > theirs ? "up" : mine < theirs ? "down" : "even" };
  }
  if (st.phase === "final") {
    if (st.outcome === "halved") return { text: "Halved", tone: "halved" };
    if (st.how === "conceded") return st.outcome === side ? { text: "Won by concession", tone: "won" } : { text: "Conceded", tone: "lost" }; // CUP9
    return st.outcome === side ? { text: `Won ${st.score}`, tone: "won" } : { text: `Lost ${st.score}`, tone: "lost" };
  }
  if (!st.leader) return { text: "AS", tone: "even" };
  return st.leader === side ? { text: `${st.margin} UP`, tone: "up" } : { text: `${st.margin} DOWN`, tone: "down" };
}

/** Board wording with the team named: "USA 2 UP", "Europe win 3&2", "All square", "Halved". */
export function withTeam(st: MatchStatus, teamName: (s: Side) => string): string {
  if (st.phase === "upcoming") return "Not started";
  if (st.waiting) return st.score;
  if (st.nassau) {
    if (!st.leader) return st.phase === "final" ? `Halved ${st.score}` : `All square ${st.score}`;
    return `${teamName(st.leader)} ${st.phase === "final" ? "win" : "lead"} ${st.score}`;
  }
  if (st.phase === "final") return st.outcome === "halved" ? "Halved" : `${teamName(st.outcome as Side)} win ${st.score}`; // CUP9: "by concession" reads naturally here
  if (!st.leader) return "All square";
  return `${teamName(st.leader)} ${st.score}`;
}

export const FORMAT_INFO: Record<string, { label: string; short: string; rule: string; perSide: number; teamBall: boolean }> = {
  singles: { label: "Singles", short: "Singles", rule: "1 v 1 · match play", perSide: 1, teamBall: false },
  fourball: { label: "Four-Ball", short: "Four-Ball", rule: "Better ball · each plays their own ball", perSide: 2, teamBall: false },
  foursomes: { label: "Foursomes", short: "Foursomes", rule: "Alternate shot · one ball per side", perSide: 2, teamBall: true },
  scramble: { label: "Scramble", short: "Scramble", rule: "Two-person scramble · one ball per side", perSide: 2, teamBall: true },
};
export function formatInfo(f: string) { return FORMAT_INFO[f] || { label: f, short: f, rule: "Match play", perSide: 2, teamBall: false }; }
