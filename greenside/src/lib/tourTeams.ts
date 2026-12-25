// WS-T5 (T4) — TEAM stroke-play formats for tournaments. PURE (no DOM, storage or network), shared by the
// tournament Durable Object (worker/tourMatch.ts) and the screens (components/tournament/TeamBoard.tsx).
//
//   fourball   two-person better ball: each partner plays their own ball; the better NET (or gross) score on a
//              hole counts. A hole counts once at least one partner has a score on it.
//   aggregate  team total: every partner's score on a hole counts (a hole counts once every partner has one).
//   scramble   one team ball: the team's score is recorded on ANY teammate's card (all may record it); the
//              lowest recorded score counts and a disagreement between cards is flagged for the committee.
//
// Handicap allowances (WHS Rules of Handicapping, Appendix C, recommended; every value is configurable):
//   four-ball stroke play 85% of each player's course handicap · individual-style aggregate 95% ·
//   two-person scramble 35% (lower) + 15% (higher) · four-person scramble 25/20/15/10% (lowest to highest).
// Golfers score in the everyday Round screen on their own cards (the shared hole experience); teams are formed
// from the pairings: the first `size` golfers in a group (seat order) are one team, the next `size` the next.
import { strokesOn, sisOf } from "./golf";
import type { BoardHole } from "./tournament";
import { roundWHS, teamHandicapU, isTeamExact } from "./whs"; // WHS8 — versioned team rounding

export type TeamKind = "fourball" | "aggregate" | "scramble";
export const TEAM_LABEL: Record<TeamKind, string> = { fourball: "Better ball (four-ball)", aggregate: "Team aggregate", scramble: "Scramble" };
export const TEAM_RULE_TEXT: Record<TeamKind, string> = {
  fourball: "Each partner plays their own ball; the better score on each hole counts.",
  aggregate: "Every partner's score on each hole counts toward the team total.",
  scramble: "One team ball: record the team score on any teammate's card; the lowest score entered counts.",
};
export interface TeamRule { kind: TeamKind; size: 2 | 4; allowance: number[] }
export function recommendedAllowance(kind: TeamKind, size: 2 | 4): number[] {
  if (kind === "fourball") return [85];
  if (kind === "aggregate") return [size === 4 ? 100 : 95]; // T6 — WHS team play "all 4 balls of 4": 100%; two-person aggregate: individual stroke play 95%
  return size === 4 ? [25, 20, 15, 10] : [35, 15];
}
export function cleanTeam(raw: any): TeamRule | null {
  if (!raw || typeof raw !== "object") return null;
  const kind: TeamKind = raw.kind === "aggregate" || raw.kind === "scramble" ? raw.kind : raw.kind === "fourball" ? "fourball" : (null as any);
  if (!kind) return null;
  const size: 2 | 4 = kind === "fourball" ? 2 : Number(raw.size) === 4 ? 4 : 2;
  const rec = recommendedAllowance(kind, size);
  const given = Array.isArray(raw.allowance) ? raw.allowance : [];
  const allowance = rec.map((d, i) => { const n = Number(given[i]); return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : d; });
  return { kind, size, allowance };
}
export function allowanceText(rule: TeamRule): string {
  if (rule.kind === "scramble") return rule.allowance.map((a) => `${a}%`).join(" / ") + " of course handicaps (lowest first)";
  return `${rule.allowance[0]}% of each course handicap`;
}

// ---------------------------------------------------------------- teams from the pairings
export interface TeamDef { id: string; group: string; pids: string[] }
// groupOf: pid -> group; seat: pid -> seat number (lower first). Groups with a remainder make a smaller team.
export function teamsFromGroups(groupOf: Record<string, string | null>, seat: Record<string, number>, size: number): TeamDef[] {
  const by = new Map<string, string[]>();
  for (const [pid, g] of Object.entries(groupOf)) if (g) by.set(g, [...(by.get(g) || []), pid]);
  const out: TeamDef[] = [];
  for (const g of [...by.keys()].sort((a, b) => Number(a) - Number(b) || a.localeCompare(b))) {
    const ps = by.get(g)!.sort((a, b) => (seat[a] ?? 1e9) - (seat[b] ?? 1e9) || a.localeCompare(b));
    for (let i = 0, k = 0; i < ps.length; i += size, k++) out.push({ id: `${g}${String.fromCharCode(65 + k)}`, group: g, pids: ps.slice(i, i + size) });
  }
  return out;
}
// Handicap strokes for a team: per player (fourball / aggregate) or one team handicap (scramble).
// WHS8 — `calc` is the event's locked version (src/lib/whs.ts). whs-2024.2: every value is rounded ONCE, from the
// unrounded Course Handicaps, .5 away from zero (CH 5 and 11.4 at 35/15 -> 3.46 -> 3; a plus 2.5 -> +3). Any other
// version (an event locked earlier, or no calc given) keeps the original arithmetic exactly: Math.round per player,
// and the scramble total rounded to one decimal first (3.46 -> 3.5 -> 4), so their stored results never move.
export function teamStrokes(rule: TeamRule, courseHcp: Record<string, number>, pids: string[], calc?: string): { per: Record<string, number>; team: number | null } {
  if (isTeamExact(calc)) {
    if (rule.kind !== "scramble") { const per: Record<string, number> = {}; for (const p of pids) per[p] = roundWHS((courseHcp[p] ?? 0) * rule.allowance[0] / 100); return { per, team: null }; }
    return { per: {}, team: roundWHS(teamHandicapU(pids.map((p) => courseHcp[p] ?? 0), rule.allowance)) };
  }
  if (rule.kind !== "scramble") {
    const per: Record<string, number> = {};
    for (const p of pids) per[p] = Math.round((courseHcp[p] ?? 0) * rule.allowance[0] / 100);
    return { per, team: null };
  }
  const sorted = [...pids].map((p) => courseHcp[p] ?? 0).sort((a, b) => a - b);
  const team = Math.round(sorted.reduce((s, ch, i) => s + ch * (rule.allowance[i] ?? 0) / 100, 0) * 10) / 10;
  return { per: {}, team: Math.round(team) };
}

// ---------------------------------------------------------------- the team board
export interface TeamRow {
  id: string; group: string; pids: string[];
  thru: number; complete: boolean; gross: number; net: number; toPar: number;
  hcp: number | null; strokes: Record<string, number>;
  pos: number | null; posLabel: string; out: boolean;
  conflicts: number[];                // scramble: holes where teammates' cards disagree
}
export function computeTeamBoard(o: {
  holes: BoardHole[]; teams: TeamDef[]; rule: TeamRule; scores: Record<string, Record<string, number>>;
  courseHcp: Record<string, number>; competition: "gross" | "net"; out?: (pid: string) => boolean;
  calc?: string;                      // WHS8 — the event's locked handicap calculation (teamStrokes)
}): TeamRow[] {
  const val = (pid: string, num: number) => { const v = Number(o.scores[pid]?.[num]); return Number.isFinite(v) && v >= 1 ? v : null; };
  const rows: TeamRow[] = o.teams.map((t) => {
    const live = t.pids.filter((p) => !o.out?.(p));
    const hs = teamStrokes(o.rule, o.courseHcp, t.pids, o.calc); // WHS8: versioned
    let thru = 0, gross = 0, net = 0, par = 0; const conflicts: number[] = [];
    for (const h of o.holes) {
      if (o.rule.kind === "scramble") {
        const vs = t.pids.map((p) => val(p, h.num)).filter((v): v is number => v != null);
        if (!vs.length) continue;
        if (new Set(vs).size > 1) conflicts.push(h.num);
        const g = Math.min(...vs);
        thru++; par += h.par; gross += g; net += g - strokesOn(hs.team || 0, h.si, sisOf(o.holes));
      } else if (o.rule.kind === "fourball") {
        const vs = live.map((p) => { const g = val(p, h.num); return g == null ? null : { g, n: g - strokesOn(hs.per[p] || 0, h.si, sisOf(o.holes)) }; }).filter(Boolean) as { g: number; n: number }[];
        if (!vs.length) continue;
        thru++; par += h.par; gross += Math.min(...vs.map((x) => x.g)); net += Math.min(...vs.map((x) => x.n));
      } else {
        if (!live.length) continue;
        const vs = live.map((p) => val(p, h.num));
        if (vs.some((v) => v == null)) continue;
        thru++; par += h.par * live.length;
        for (let i = 0; i < live.length; i++) { gross += vs[i]!; net += vs[i]! - strokesOn(hs.per[live[i]] || 0, h.si, sisOf(o.holes)); }
      }
    }
    const out = !live.length || (o.rule.kind === "aggregate" && live.length < t.pids.length);
    const toPar = (o.competition === "gross" ? gross : net) - par;
    return { id: t.id, group: t.group, pids: t.pids, thru, complete: thru === o.holes.length && o.holes.length > 0, gross, net, toPar, hcp: hs.team, strokes: hs.per, pos: null, posLabel: "", out, conflicts };
  });
  const ranked = rows.filter((r) => !r.out && r.thru > 0).sort((a, b) => a.toPar - b.toPar || b.thru - a.thru);
  ranked.forEach((r, i) => { r.pos = i > 0 && ranked[i - 1].toPar === r.toPar ? ranked[i - 1].pos : i + 1; });
  for (const r of ranked) r.posLabel = (ranked.filter((x) => x.pos === r.pos).length > 1 ? "T" : "") + r.pos;
  for (const r of rows) if (r.out) r.posLabel = "NR";
  const rest = rows.filter((r) => !ranked.includes(r));
  return [...ranked, ...rest.sort((a, b) => Number(a.out) - Number(b.out) || a.id.localeCompare(b.id))];
}
// "Reed / Cole" from full names (surnames; full name when it is one word).
export function teamName(names: string[]): string {
  return names.map((n) => { const p = String(n || "").trim().split(/\s+/); return p.length > 1 ? p[p.length - 1] : p[0] || ""; }).join(" / ");
}
