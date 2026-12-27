// Ryder Cup match-play engine. Pure, deterministic golf logic — unit-tested separately.
// Everything here works off integer course handicaps and hole Stroke Index (SI 1 = hardest).
//
// CUP9 — versioned handicap arithmetic. A match carries the calculation it LOCKED under (`calc`, stored per match by
// worker/CupEvent.ts at its first score; see src/lib/cupWhs.ts):
//   legacy (no calc)  the original arithmetic below: integer handicaps, team allowances rounded with Math.round
//                     (foursomes 50% / scramble 35-15 from already-rounded handicaps = two roundings), four-ball 100%.
//   whs-2024.2        WHS Appendix C from the UNROUNDED Course Handicaps (`ch`), each value rounded ONCE with roundWHS
//                     (.5 away from zero): singles 100% (difference of rounded Playing Handicaps), four-ball 90%
//                     (strokes off the lowest from unrounded values), foursomes 50% of the combined pair, scramble
//                     35% low / 15% high; the side with the higher value receives the rounded difference.
// Locked matches are never recomputed under a newer version: the version travels with the match.
// CUP9 — concessions and stopped matches (Rules of Golf 3.2a): a hole conceded by a side is won by the other side
// whatever was entered; a conceded match is final for the other side; a match the Cup was finalized without (rain,
// darkness) is decided by the committee's recorded policy (`stop`: halved, or the result as it stood).
import { roundWHS, teamHandicapU, HCP_CALC } from "./whs.ts"; // GAMES9: explicit extension (GolfRound -> games -> cup loads under node type-stripping)

export type HcpMethod = "low" | "full" | "gross";
export type Format = "singles" | "fourball" | "foursomes" | "scramble";
export type Side = "A" | "B";

export interface CupCourse { pars: number[]; sis: number[]; sisBy?: Record<string, number[]> | null; } // sisBy: a golfer's own stroke indexes (tee category) when they differ // parallel arrays, 9 or 18 holes

// Allocate `S` handicap strokes across holes by Stroke Index. Positive gives strokes on the hardest
// holes first (SI 1,2,…); negative (a plus handicap) gives strokes back on the easiest (SI 18,17,…).
// Handles any S, wrapping for >18 (a second stroke on the hardest holes), and 9- or 18-hole sets.
export function allocateStrokes(S: number, sis: number[]): number[] {
  const n = sis.length;
  const out = new Array(n).fill(0);
  if (!S || n === 0) return out;
  const sign = S > 0 ? 1 : -1;
  let rem = Math.abs(Math.round(S));
  const full = Math.floor(rem / n);
  if (full) for (let i = 0; i < n; i++) out[i] += sign * full;
  rem -= full * n;
  if (rem > 0) {
    const order = sis.map((si, i) => ({ si, i })).sort((a, b) => (sign > 0 ? a.si - b.si : b.si - a.si));
    for (let k = 0; k < rem && k < n; k++) out[order[k].i] += sign;
  }
  return out;
}

// 2-person team handicap for alternate-shot (foursomes): 50% of the combined handicaps (USGA).
export function foursomesTeamHcp(hcps: number[]): number {
  return Math.round(0.5 * hcps.reduce((a, b) => a + b, 0));
}
// 2-person scramble team handicap: 35% of the low + 15% of the high (common 2-man scramble allowance).
export function scrambleTeamHcp(hcps: number[]): number {
  if (hcps.length === 1) return Math.round(hcps[0]);
  const sorted = [...hcps].sort((a, b) => a - b);
  return Math.round(0.35 * sorted[0] + 0.15 * sorted[sorted.length - 1]);
}

export type Scoring = "match" | "nassau"; // 1 point per match, or 3 (front 9 / back 9 / total 18)

export interface CupPlayerIn { id: string; hcp: number; ch?: number } // ch: unrounded Course Handicap (CUP9 exact calc)
export interface MatchInput {
  format: Format;
  method: HcpMethod;
  sideA: CupPlayerIn[];
  sideB: CupPlayerIn[];
  // Gross scores. Per-player formats (singles, fourball) key by player id; team formats
  // (foursomes, scramble) key by the side letter "A"/"B".
  gross: Record<string, (number | null)[]>;
  course: CupCourse;
  scoring?: Scoring; // default "match"
  date?: string | null; // P14-C: the day it is played, when set
  calc?: string;     // CUP9: the handicap calculation this match locked under (absent = legacy)
  conceded?: Record<number | string, Side>; // CUP9: hole index -> the side that CONCEDED that hole
  concededBy?: Side | null;                 // CUP9: the side that conceded the match
  stop?: "halve" | "asis" | null;           // CUP9: committee decision for a match stopped unfinished at the Cup's finalize
}

// CUP9 — handicap strokes per score entity (team-ball formats: "A"/"B"; others: player ids) across the holes. The ONE
// allocation the engine, the scorecard and the hole view all use.
export function entityStrokes(m: Pick<MatchInput, "format" | "method" | "sideA" | "sideB" | "calc">, sis: number[], sisBy?: Record<string, number[]> | null): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  // Own-ball formats: a golfer whose card prints another stroke-index row (tee category) is allocated on that row.
  const so = (id: string) => { const v = sisBy?.[id]; return Array.isArray(v) && v.length === sis.length ? v : sis; };
  const teamBall = m.format === "foursomes" || m.format === "scramble";
  const zero = () => sis.map(() => 0);
  if (m.calc === HCP_CALC) {
    const chOf = (p: CupPlayerIn) => (typeof p.ch === "number" && Number.isFinite(p.ch) ? p.ch : p.hcp);
    if (m.method === "gross") {
      if (teamBall) { out.A = zero(); out.B = zero(); } else for (const p of [...m.sideA, ...m.sideB]) out[p.id] = zero();
      return out;
    }
    if (teamBall) {
      const team = (side: CupPlayerIn[]) => {
        const chs = side.map(chOf);
        if (m.format === "foursomes") return 0.5 * chs.reduce((a, b) => a + b, 0);
        return chs.length === 1 ? chs[0] : teamHandicapU(chs, [35, 15]);
      };
      const tA = team(m.sideA), tB = team(m.sideB);
      if (m.method === "low") {
        const d = roundWHS(Math.abs(tA - tB));
        out.A = allocateStrokes(tA > tB ? d : 0, sis); out.B = allocateStrokes(tB > tA ? d : 0, sis);
      } else { out.A = allocateStrokes(roundWHS(tA), sis); out.B = allocateStrokes(roundWHS(tB), sis); }
      return out;
    }
    const everyone = [...m.sideA, ...m.sideB];
    if (m.format === "fourball") {
      const adj = everyone.map((p) => chOf(p) * 0.9);
      const lo = Math.min(...adj);
      everyone.forEach((p, i) => { out[p.id] = allocateStrokes(m.method === "low" ? roundWHS(adj[i] - lo) : roundWHS(adj[i]), so(p.id)); });
      return out;
    }
    const ph = everyone.map((p) => roundWHS(chOf(p)));
    const lo = Math.min(...ph);
    everyone.forEach((p, i) => { out[p.id] = allocateStrokes(m.method === "low" ? ph[i] - lo : ph[i], so(p.id)); });
    return out;
  }
  // legacy arithmetic (matches locked before CUP9) — unchanged
  if (teamBall) {
    const teamHcp = (side: { hcp: number }[]) =>
      m.format === "foursomes" ? foursomesTeamHcp(side.map((p) => p.hcp)) : scrambleTeamHcp(side.map((p) => p.hcp));
    const hA = teamHcp(m.sideA);
    const hB = teamHcp(m.sideB);
    const base = m.method === "gross" ? 0 : m.method === "low" ? Math.min(hA, hB) : 0;
    out.A = allocateStrokes(m.method === "gross" ? 0 : hA - base, sis);
    out.B = allocateStrokes(m.method === "gross" ? 0 : hB - base, sis);
    return out;
  }
  const everyone = [...m.sideA, ...m.sideB];
  const minHcp = Math.min(...everyone.map((p) => p.hcp));
  for (const p of everyone) out[p.id] = allocateStrokes(m.method === "gross" ? 0 : m.method === "low" ? p.hcp - minHcp : p.hcp, so(p.id));
  return out;
}

export interface MatchResult {
  holesPlayed: number;
  holesTotal: number;
  up: number;          // signed net of holes won, + favours A
  leader: Side | null;
  decided: boolean;    // closed out, or all holes played
  final: boolean;      // every hole played OR closed out (no more play)
  dormie: boolean;     // leader is up by exactly the holes remaining
  label: string;       // "A 3&2", "2 UP", "AS", "1 UP" …
  statusShort: string; // live banner, e.g. "A 2 UP", "AS", "A dormie"
  points: { A: number; B: number };     // banked once the match is final
  projected: { A: number; B: number };  // live projection while in progress
  holeResults: (Side | "halve" | null)[]; // per hole
  scoring: Scoring;
  segments?: { key: "front" | "back" | "total"; label: string; result: SegResult }[]; // nassau only
  how?: "conceded" | "stopped-halved" | "stopped-asis" | null; // CUP9: a match that ended off the course
  waiting?: true;      // Ryder Cup: a golfer has no handicap and nobody has decided what to play at. Holes are counted, nothing is won.
}

// One Nassau segment (front 9 / back 9 / total 18), decided by holes won — a tie goes to whoever won
// the hardest-handicap (lowest-SI) hole in the segment.
export interface SegResult {
  winner: Side | null;  // null only if every decisive hole halved
  a: number; b: number; // holes won in the segment
  played: number; holes: number;
  complete: boolean;    // all holes played, or the segment can no longer be caught
  tiedBySI: boolean;    // decided by the hardest-hole tiebreak
}

function segResult(holeResults: (Side | "halve" | null)[], sis: number[], lo: number, hi: number): SegResult {
  let a = 0, b = 0, played = 0; const holes = hi - lo + 1;
  for (let i = lo; i <= hi; i++) { const r = holeResults[i]; if (r == null) continue; played++; if (r === "A") a++; else if (r === "B") b++; }
  const complete = played === holes || Math.abs(a - b) > holes - played; // all in, or can't be caught
  let winner: Side | null = a > b ? "A" : b > a ? "B" : null, tiedBySI = false;
  if (winner == null) { // tie on holes → hardest won hole decides
    const won: { si: number; r: Side }[] = [];
    for (let i = lo; i <= hi; i++) { const r = holeResults[i]; if (r === "A" || r === "B") won.push({ si: sis[i], r }); }
    won.sort((x, y) => x.si - y.si);
    if (won.length) { winner = won[0].r; tiedBySI = true; }
  }
  return { winner, a, b, played, holes, complete, tiedBySI };
}

// Net score for each side on each hole, applying the chosen handicap method and format.
function sideNets(m: MatchInput): { A: (number | null)[]; B: (number | null)[] } {
  const { sis } = m.course;
  const n = sis.length;
  const teamBall = m.format === "foursomes" || m.format === "scramble";
  const st = entityStrokes(m, sis, m.course.sisBy);
  const net = (g: (number | null)[], s: number[]) =>
    Array.from({ length: n }, (_, h) => (g[h] == null ? null : (g[h] as number) - (s[h] || 0)));
  if (teamBall) return { A: net(m.gross["A"] || [], st.A), B: net(m.gross["B"] || [], st.B) };
  // Per-player formats: the side's best net per hole.
  const bestNet = (side: { id: string }[]) => {
    const nets = side.map((p) => net(m.gross[p.id] || [], st[p.id] || []));
    return Array.from({ length: n }, (_, h) => {
      const vals = nets.map((arr) => arr[h]).filter((v) => v != null) as number[];
      return vals.length ? Math.min(...vals) : null;
    });
  };
  return { A: bestNet(m.sideA), B: bestNet(m.sideB) };
}

export function computeMatch(m: MatchInput): MatchResult {
  const n = m.course.sis.length;
  const { A, B } = sideNets(m);
  const holeResults: (Side | "halve" | null)[] = [];
  let up = 0;
  let holesPlayed = 0;
  let decided = false, decUp = 0, decRem = 0; // frozen at the hole the match was clinched
  const conc = m.conceded || {};
  for (let h = 0; h < n; h++) {
    const ch = conc[h] ?? conc[String(h)];
    if (ch === "A" || ch === "B") { holesPlayed++; if (ch === "B") { up += 1; holeResults.push("A"); } else { up -= 1; holeResults.push("B"); } } // CUP9: a conceded hole is the other side's
    else if (A[h] == null || B[h] == null) { holeResults.push(null); continue; }
    else { holesPlayed++;
    if ((A[h] as number) < (B[h] as number)) { up += 1; holeResults.push("A"); }
    else if ((B[h] as number) < (A[h] as number)) { up -= 1; holeResults.push("B"); }
    else holeResults.push("halve"); }
    if (!decided) {
      const rem = n - holesPlayed;
      if (Math.abs(up) > rem) { decided = true; decUp = up; decRem = rem; } // lead can't be caught
    }
  }
  const allPlayed = holesPlayed === n;
  const curLead = Math.abs(up);
  // CUP9 — how an unfinished match ended: conceded by a side (Rule 3.2a(4)), or stopped by the Cup's finalize and decided
  // by the committee's recorded policy. Neither touches a match already decided on the course.
  const otherSide = (x: Side): Side => (x === "A" ? "B" : "A");
  const how: MatchResult["how"] = decided || allPlayed ? null
    : (m.concededBy === "A" || m.concededBy === "B") ? "conceded"
    : m.stop && holesPlayed > 0 ? (m.stop === "asis" && up !== 0 ? "stopped-asis" : "stopped-halved") : null;
  const final = decided || allPlayed || !!how;
  const lead = decided ? Math.abs(decUp) : curLead;
  const remaining = decided ? decRem : n - holesPlayed;
  const leader: Side | null = how === "conceded" ? otherSide(m.concededBy as Side) : decided ? (decUp > 0 ? "A" : "B") : up > 0 ? "A" : up < 0 ? "B" : null;
  const dormie = !final && curLead > 0 && curLead === n - holesPlayed;
  const winner: Side | null = !final ? null : how === "conceded" ? leader : how === "stopped-halved" ? null : decided ? (decUp > 0 ? "A" : "B") : up > 0 ? "A" : up < 0 ? "B" : null;

  let label: string;
  if (how === "conceded") label = `${winner} wins · conceded`;
  else if (how === "stopped-halved") label = "Halved · stopped";
  else if (how === "stopped-asis") label = `${leader} ${curLead} UP · stopped`;
  else if (!holesPlayed) label = "—";
  else if (decided) label = remaining ? `${leader} ${lead}&${remaining}` : `${leader} ${lead} UP`; // won on the last hole is "1 UP", never "1&0"
  else label = up === 0 ? "AS" : `${leader} ${curLead} UP`;

  let statusShort: string;
  if (how === "conceded") statusShort = `${winner} wins · conceded after ${holesPlayed}`;
  else if (how === "stopped-halved") statusShort = `Halved · stopped after ${holesPlayed}`;
  else if (how === "stopped-asis") statusShort = `${leader} wins ${curLead} UP · stopped after ${holesPlayed}`;
  else if (!holesPlayed) statusShort = "Not started";
  else if (decided) statusShort = remaining ? `${leader} wins ${lead}&${remaining}` : `${leader} wins ${lead} UP`;
  else if (allPlayed) statusShort = up === 0 ? "Halved (AS)" : `${leader} wins ${curLead} UP`;
  else if (dormie) statusShort = `${leader} dormie · thru ${holesPlayed}`;
  else statusShort = up === 0 ? `All square · thru ${holesPlayed}` : `${leader} ${curLead} UP · thru ${holesPlayed}`;

  // Nassau needs a front-9 / back-9 / total split, so it only applies to a full 18-hole set. On a
  // 9-hole course it falls back to standard one-point match play (avoids overlapping segments).
  const scoring: Scoring = m.scoring === "nassau" && n > 9 ? "nassau" : "match";

  if (scoring === "nassau") {
    const sis = m.course.sis;
    const segDefs: { key: "front" | "back" | "total"; label: string; lo: number; hi: number }[] = [
      { key: "front", label: "Front 9", lo: 0, hi: Math.min(8, n - 1) },
    ];
    if (n > 9) segDefs.push({ key: "back", label: "Back 9", lo: 9, hi: n - 1 });
    segDefs.push({ key: "total", label: "Total 18", lo: 0, hi: n - 1 });
    const segments = segDefs.map((d) => ({ key: d.key, label: d.label, result: segResult(holeResults, sis, d.lo, d.hi) }));
    // CUP9 — a conceded match gives every unsettled segment to the other side; a stopped match settles them per policy.
    const preFinal = segments.every((sg) => sg.result.complete);
    const nConc: Side | null = !preFinal && (m.concededBy === "A" || m.concededBy === "B") ? m.concededBy : null;
    const nStop = !preFinal && !nConc && !!m.stop && holesPlayed > 0;
    if (nConc || nStop) for (const sg of segments) {
      const r = sg.result; if (r.complete) continue;
      r.complete = true; r.tiedBySI = false;
      r.winner = nConc ? otherSide(nConc) : m.stop === "asis" ? (r.a > r.b ? "A" : r.b > r.a ? "B" : null) : null;
    }
    const pts = { A: 0, B: 0 }, proj = { A: 0, B: 0 };
    for (const s of segments) {
      const r = s.result;
      if (r.complete) { if (r.winner === "A") pts.A += 1; else if (r.winner === "B") pts.B += 1; else { pts.A += 0.5; pts.B += 0.5; } }
      if (r.played > 0) { if (r.winner === "A") proj.A += 1; else if (r.winner === "B") proj.B += 1; else { proj.A += 0.5; proj.B += 0.5; } }
    }
    // A Nassau match is final only when every segment is settled — not when match-play happens to
    // be mathematically clinched. A segment (e.g. the back 9 or total) can still be live after the
    // overall holes-up lead can no longer be caught, so those points are not yet banked.
    const nassauFinal = segments.every((s) => s.result.complete);
    const nf = (x: number) => (Number.isInteger(x) ? `${x}` : `${Math.floor(x)}½`);
    const nLabel = !holesPlayed ? "—" : nassauFinal ? `${nf(pts.A)}–${nf(pts.B)}` : `${nf(proj.A)}–${nf(proj.B)}`;
    const nStatus = !holesPlayed ? "Not started"
      : nassauFinal ? `Final · ${nf(pts.A)}–${nf(pts.B)} pts`
      : `${nf(proj.A)}–${nf(proj.B)} pts · thru ${holesPlayed}`;
    const nHow: MatchResult["how"] = nConc ? "conceded" : nStop ? (m.stop === "asis" ? "stopped-asis" : "stopped-halved") : null;
    return { holesPlayed, holesTotal: n, up, leader, decided: nassauFinal, final: nassauFinal, dormie, label: nLabel, statusShort: nStatus, points: pts, projected: proj, holeResults, scoring, segments, ...(nHow ? { how: nHow } : {}) };
  }

  const points = final ? (winner === "A" ? { A: 1, B: 0 } : winner === "B" ? { A: 0, B: 1 } : { A: 0.5, B: 0.5 }) : { A: 0, B: 0 };
  // Projection reflects only matches that are actually under way: a match nobody has teed off in
  // contributes nothing (so the board doesn't read "projected 1.5–1.5" before the first tee shot).
  const projected = final ? points : !holesPlayed ? { A: 0, B: 0 } : up > 0 ? { A: 1, B: 0 } : up < 0 ? { A: 0, B: 1 } : { A: 0.5, B: 0.5 };

  return { holesPlayed, holesTotal: n, up, leader, decided, final, dormie, label, statusShort, points, projected, holeResults, scoring: "match", ...(how ? { how } : {}) };
}

// Roll match results into the Cup scoreboard. Banked = points from finished matches; projected
// adds the current leader of each in-progress match.
export function cupTotals(results: MatchResult[]): { banked: { A: number; B: number }; projected: { A: number; B: number } } {
  const banked = { A: 0, B: 0 };
  const projected = { A: 0, B: 0 };
  for (const r of results) {
    banked.A += r.points.A; banked.B += r.points.B;
    projected.A += r.projected.A; projected.B += r.projected.B;
  }
  return { banked, projected };
}

// Points needed to clinch (win) and to retain, given the total matches/points in play.
export function clinch(totalPoints: number): { toWin: number; toRetain: number } {
  // Winning the Cup outright means strictly more than half the points in play. With half-points
  // possible, that threshold is total/2 + 0.5 (e.g. 6½ of 12 wins — not 7). Retaining needs a tie.
  return { toWin: totalPoints / 2 + 0.5, toRetain: totalPoints / 2 };
}
