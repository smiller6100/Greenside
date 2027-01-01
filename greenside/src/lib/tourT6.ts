// T6 — tournament rules added in the T6 workstream. PURE (no DOM, storage or network); shared by the tournament
// Durable Object (worker/tourT6.ts), the event screens and the Round screen so the golfer, the organizer and the
// server read every match and team the same way. Scoring still comes only from the golfers' own cards through the
// shared engines (cup.ts computeMatch -> matchStatus.ts); nothing here keeps a second scoring engine.
//
//   pairMatchFromCards   better-ball PAIRS match play (four-ball): the better net score of each pair wins the hole
//   pairTeams            form the pairs for a four-ball knockout (entry order, balanced, random or set by the committee)
//   matchHeadline        the compact live line for the Round screen's totals card ("2 UP" · "thru 7")
//   aggregateTeamRounds  a multi-round team event: each round's team board summed into the event standings
import { computeMatch, type HcpMethod } from "./cup";
import { matchStatus, type MatchStatus } from "./matchStatus";
import { rng } from "./tourFormats";
import { isUnrounded, isTeamExact, roundWHS } from "./whs"; // TOUR7 (WHS8: version family)
import { teamBallCard, pairKey, type TeamBallRes } from "./teamBall"; // WHS8 — foursomes team ball

type CourseLike = { pars: (number | null)[] | null; si: (number | null)[] | null; holeNums: number[] };

// ---------------------------------------------------------------- four-ball match play (pairs)
// Each golfer's allowance (WHS Appendix C: 90% for four-ball match play) applies to their course handicap; with the
// "low" method the lowest of the four plays off zero and the others receive the difference (cup.ts sideNets).
export function pairMatchFromCards(o: { course: CourseLike; a: string[]; b: string[]; scores: Record<string, Record<string, number>>; courseHcp: Record<string, number>; allowance?: number; method?: HcpMethod }): MatchStatus {
  const nums = o.course.holeNums;
  const pars = nums.map((_, i) => Number(o.course.pars?.[i]) || 4);
  const sis = nums.map((_, i) => Number(o.course.si?.[i]) || i + 1);
  const pct = (o.allowance ?? 90) / 100;
  const gross: Record<string, (number | null)[]> = {};
  for (const pid of [...o.a, ...o.b]) gross[pid] = nums.map((n) => { const v = Number(o.scores[pid]?.[n]); return Number.isFinite(v) && v >= 1 ? v : null; });
  const side = (ps: string[]) => ps.map((id) => ({ id, hcp: Math.round((o.courseHcp[id] ?? 0) * pct) }));
  return matchStatus(computeMatch({ format: "fourball", method: o.method || "low", sideA: side(o.a), sideB: side(o.b), gross, course: { pars, sis } }));
}

// ---------------------------------------------------------------- TOUR7: one match entry point, versioned
// kind: singles (one golfer a side), fourball (better ball of two), foursomes (one ball a side: alternate shot, the side's
// score recorded on either partner's card — the lowest recorded score counts, like the scramble team ball).
// calc: the event's locked handicap calculation (src/lib/whs.ts). HCP_LEGACY keeps the pre-TOUR7 arithmetic exactly
// (each adjusted handicap rounded before differencing; legacy events never change); HCP_CALC:
//   singles    PH = round(CHu x allowance) each; the higher receives the difference
//   fourball   adjusted = CHu x allowance (unrounded); strokes = round(adjusted - lowest adjusted), once
//   foursomes  side = allowance x (CHu_a + CHu_b) (unrounded); the higher side receives round(difference), once
export type MatchKind = "singles" | "fourball" | "foursomes";
// WHS8 — foursomes team ball: src/lib/teamBall.ts. `fsRes` = committee resolutions for this round, by pairKey then
// hole. Under whs-2024.2 a hole whose partners' cards disagree has no team score until resolved; earlier versions
// keep the lower score (their stored arithmetic) — the conflict is reported either way (foursomesConflicts).
export function matchFromSides(o: { course: CourseLike; a: string[]; b: string[]; scores: Record<string, Record<string, number>>; courseHcp: Record<string, number>; allowance?: number; method?: HcpMethod; kind?: MatchKind; calc?: string; fsRes?: Record<string, Record<string, TeamBallRes>> | null }): MatchStatus {
  const kind: MatchKind = o.kind || (o.a.length > 1 || o.b.length > 1 ? "fourball" : "singles");
  const method = o.method || "low";
  if (!isUnrounded(o.calc) && kind !== "foursomes") return pairMatchFromCards(o);
  const nums = o.course.holeNums;
  const pars = nums.map((_, i) => Number(o.course.pars?.[i]) || 4);
  const sis = nums.map((_, i) => Number(o.course.si?.[i]) || i + 1);
  const cardOf = (pid: string) => nums.map((n) => { const v = Number(o.scores[pid]?.[n]); return Number.isFinite(v) && v >= 1 ? v : null; });
  const ch = (pid: string) => Number(o.courseHcp[pid] ?? 0) || 0;
  if (kind === "foursomes") {
    const pct = (o.allowance ?? 50) / 100;
    const teamCard = (ps: string[]) => teamBallCard(ps, nums, o.scores, o.fsRes?.[pairKey(ps)], isTeamExact(o.calc)).card; // WHS8
    const side = (ps: string[]) => (isUnrounded(o.calc) ? pct * ps.reduce((t, p) => t + ch(p), 0) : Math.round(pct * ps.reduce((t, p) => t + ch(p), 0)));
    const hA = side(o.a), hB = side(o.b);
    const full = method === "full";
    return matchStatus(computeMatch({ format: "singles", method, sideA: [{ id: "A", hcp: full ? roundWHS(hA) : hA }], sideB: [{ id: "B", hcp: full ? roundWHS(hB) : hB }], gross: { A: teamCard(o.a), B: teamCard(o.b) }, course: { pars, sis } }));
  }
  const pct = (o.allowance ?? (kind === "fourball" ? 90 : 100)) / 100;
  const gross: Record<string, (number | null)[]> = {};
  for (const pid of [...o.a, ...o.b]) gross[pid] = cardOf(pid);
  const hcpOf = (pid: string) => (kind === "singles" || method === "full" ? roundWHS(ch(pid) * pct) : ch(pid) * pct);
  const side = (ps: string[]) => ps.map((id) => ({ id, hcp: hcpOf(id) }));
  return matchStatus(computeMatch({ format: kind === "singles" ? "singles" : "fourball", method, sideA: side(o.a), sideB: side(o.b), gross, course: { pars, sis } }));
}
export const isPairsKind = (k: any) => k === "fourball" || k === "foursomes";
// WHS8 — unresolved foursomes conflicts of one match (both sides), for the committee and the pair.
export function foursomesConflicts(o: { holeNums: number[]; a: string[]; b: string[]; scores: Record<string, Record<string, number>>; fsRes?: Record<string, Record<string, TeamBallRes>> | null; calc?: string }): { side: "A" | "B"; pids: string[]; hole: number; cards: Record<string, number | null> }[] {
  const out: { side: "A" | "B"; pids: string[]; hole: number; cards: Record<string, number | null> }[] = [];
  for (const [side, ps] of [["A", o.a], ["B", o.b]] as const) for (const c of teamBallCard(ps, o.holeNums, o.scores, o.fsRes?.[pairKey(ps)], isTeamExact(o.calc)).conflicts) out.push({ side, pids: ps, hole: c.hole, cards: c.cards });
  return out;
}

// ---------------------------------------------------------------- forming pairs
export type PairMode = "entry" | "balanced" | "random" | "manual";
export const PAIR_LABEL: Record<PairMode, string> = { entry: "Entry order", balanced: "Balanced (low with high)", random: "Random", manual: "Set by the committee" };
export interface PairEntry { pid: string; createdAt: number; hcpIndex: number | null }
// Returns pairs (two golfers each; an odd golfer out is returned in `left`). Manual pairs are validated: every
// golfer at most once, only golfers in the field; golfers not placed by the committee are paired in entry order.
export function pairTeams(entries: PairEntry[], mode: PairMode, seed = 1, manual: string[][] = []): { pairs: string[][]; left: string[] } {
  const byEntry = [...entries].sort((a, b) => a.createdAt - b.createdAt || a.pid.localeCompare(b.pid));
  const field = new Set(byEntry.map((e) => e.pid));
  let order: string[];
  const pairs: string[][] = [];
  if (mode === "manual") {
    const used = new Set<string>();
    for (const p of manual) {
      const two = (Array.isArray(p) ? p : []).map(String).filter((x) => field.has(x) && !used.has(x));
      if (two.length === 2 && two[0] !== two[1]) { pairs.push(two); two.forEach((x) => used.add(x)); }
    }
    order = byEntry.map((e) => e.pid).filter((p) => !used.has(p));
  } else if (mode === "random") {
    const r = rng(seed); order = byEntry.map((e) => e.pid);
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  } else if (mode === "balanced") {
    const s = [...byEntry].sort((a, b) => (a.hcpIndex ?? 99) - (b.hcpIndex ?? 99) || a.createdAt - b.createdAt).map((e) => e.pid);
    order = [];
    while (s.length > 1) order.push(s.shift()!, s.pop()!);
    order.push(...s);
  } else order = byEntry.map((e) => e.pid);
  for (let i = 0; i + 1 < order.length; i += 2) pairs.push([order[i], order[i + 1]]);
  return { pairs, left: order.length % 2 ? [order[order.length - 1]] : [] };
}
// A pair's seeding index: the sum of the two indexes (no index counts as 36), lower is the better pair.
export const pairIndex = (ix: (number | null)[]) => ix.reduce<number>((s, x) => s + (x ?? 36), 0);
export const pairName = (names: string[]) => names.map((n) => { const p = String(n || "").trim().split(/\s+/); return p.length > 1 ? p[p.length - 1] : p[0] || ""; }).join(" / ");

// ---------------------------------------------------------------- the Round screen's live match line
// Viewer-relative: "2 UP" / "1 DOWN" / "AS" while live, "Won 3&2" / "Lost 1 UP" / "Halved" when final. The detail is
// the holes played ("thru 7", "Dormie · thru 15") so the totals card stays two short lines.
export interface MatchHeadline { value: string; detail: string; tone: "up" | "down" | "even" | "won" | "lost" }
export function matchHeadline(st: MatchStatus, mySide: "A" | "B", decided?: { won: boolean; label: string } | null): MatchHeadline {
  if (decided) return { value: decided.won ? "Won" : "Lost", detail: decided.label, tone: decided.won ? "won" : "lost" };
  if (st.phase === "final") {
    if (st.outcome === "halved") return { value: "Halved", detail: "Extra holes decide it", tone: "even" };
    const won = st.outcome === mySide;
    return { value: `${won ? "Won" : "Lost"} ${st.score}`, detail: "Match complete", tone: won ? "won" : "lost" };
  }
  if (!st.thru) return { value: "AS", detail: "Not started", tone: "even" };
  if (!st.leader) return { value: "AS", detail: `thru ${st.thru}`, tone: "even" };
  const up = st.leader === mySide;
  return { value: `${st.margin} ${up ? "UP" : "DOWN"}`, detail: st.dormie ? `Dormie · thru ${st.thru}` : `thru ${st.thru}`, tone: up ? "up" : "down" };
}
// The live status from the round's own cards (singles or four-ball). `sides` are the golfers of each side.
export function liveMatch(o: { course: CourseLike; sides: { A: string[]; B: string[] }; scores: Record<string, Record<string, number>>; courseHcp: Record<string, number>; allowance: number; method: HcpMethod; kind?: MatchKind; calc?: string; fsRes?: Record<string, Record<string, TeamBallRes>> | null }): MatchStatus {
  return matchFromSides({ course: o.course, a: o.sides.A, b: o.sides.B, scores: o.scores, courseHcp: o.courseHcp, allowance: o.allowance, method: o.method, kind: o.kind, calc: o.calc, fsRes: o.fsRes }); // TOUR7 (WHS8: fsRes)
}

// ---------------------------------------------------------------- multi-round team events
export interface TeamRoundRow { id: string; pids: string[]; thru: number; complete: boolean; gross: number; net: number; toPar: number; out: boolean }
export interface TeamTotalRow { id: string; pids: string[]; toPar: number; gross: number; net: number; thru: number; complete: boolean; out: boolean; rounds: Record<number, { toPar: number; thru: number; complete: boolean; out: boolean } | null>; pos: number | null; posLabel: string }
// Sum each counted round's team result. A team is NR (out) if it is out in any counted round it played; the live
// round contributes its holes so far. Ranked by total to par (ties share a place), fewer holes played last.
export function aggregateTeamRounds(rounds: { n: number; counted: boolean; rows: TeamRoundRow[] }[]): TeamTotalRow[] {
  const ids = new Map<string, string[]>();
  for (const r of rounds) for (const row of r.rows) if (!ids.has(row.id)) ids.set(row.id, row.pids);
  const out: TeamTotalRow[] = [...ids.entries()].map(([id, pids]) => {
    const t: TeamTotalRow = { id, pids, toPar: 0, gross: 0, net: 0, thru: 0, complete: true, out: false, rounds: {}, pos: null, posLabel: "" };
    let any = false;
    for (const r of rounds) {
      const row = r.rows.find((x) => x.id === id) || null;
      t.rounds[r.n] = row ? { toPar: row.toPar, thru: row.thru, complete: row.complete, out: row.out } : null;
      if (!r.counted) continue;
      if (!row || !row.thru) { t.complete = false; continue; }
      any = true; t.toPar += row.toPar; t.gross += row.gross; t.net += row.net; t.thru = row.thru;
      if (!row.complete) t.complete = false;
      if (row.out) t.out = true;
    }
    if (!any) { t.complete = false; t.thru = 0; }
    return t;
  });
  const played = (t: TeamTotalRow) => rounds.filter((r) => r.counted && (t.rounds[r.n]?.thru || 0) > 0).length;
  const ranked = out.filter((t) => !t.out && t.thru > 0).sort((a, b) => a.toPar - b.toPar || played(b) - played(a) || b.thru - a.thru);
  ranked.forEach((r, i) => { const p = ranked[i - 1]; r.pos = i > 0 && p.toPar === r.toPar && played(p) === played(r) ? p.pos : i + 1; });
  for (const r of ranked) r.posLabel = (ranked.filter((x) => x.pos === r.pos).length > 1 ? "T" : "") + r.pos;
  for (const r of out) if (r.out) r.posLabel = "NR";
  const rest = out.filter((r) => !ranked.includes(r)).sort((a, b) => Number(a.out) - Number(b.out) || a.id.localeCompare(b.id));
  return [...ranked, ...rest];
}
// Later-round pairings for a team event: teams stay together, leaders out last; `perGroup` teams share a group.
export function teamRoundGroups(order: string[][], perGroup: number): Record<string, string> {
  const out: Record<string, string> = {};
  const n = Math.max(1, perGroup);
  order.forEach((pids, i) => { for (const p of pids) out[p] = String(Math.floor(i / n) + 1); });
  return out;
}

// ---------------------------------------------------------------- names (privacy)
export type NamesMode = "full" | "initials" | "consent";
export function initialsOf(name: string): string {
  const p = String(name || "").trim().split(/\s+/).filter(Boolean);
  return p.length ? p.map((w) => w[0].toUpperCase() + ".").join("") : "—";
}
