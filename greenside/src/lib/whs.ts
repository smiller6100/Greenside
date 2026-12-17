// TOUR7 — WHS handicap allowances and Playing Handicap arithmetic for tournaments. PURE (no DOM, storage or network).
//
// Source: USGA Rules of Handicapping, Appendix C (Handicap Allowances) and Rule 6.2a (Playing Handicap). The usga.org
// pages could not be fetched from this environment (blocked by the network policy); the table below is the list the
// owner's brief supplied as verified against Appendix C:
//   individual stroke play 95% · singles match play 100% · four-ball stroke play 85% · four-ball match play 90% ·
//   foursomes 50% of the combined team handicap · 2-player scramble 35% low / 15% high ·
//   4-player scramble 25 / 20 / 15 / 10% low to high · all four scores count 100%.
// Two-person aggregate stroke play is NOT in Appendix C: GS2 uses 95% there as a configurable committee default.
//
// Calculation order (version HCP_CALC):
//   Course Handicap (unrounded)  CHu = index x slope / 113 + (course rating - par)            (18 holes)
//                                CHu = (index / 2) x slope / 113 + (9-hole rating - 9-hole par) (9-hole tee)
//   Playing Handicap             PH = round(CHu x allowance)  — the allowance applies to the UNROUNDED Course
//                                Handicap and only the result is rounded (Rule 6.2a). Rounding: nearest whole number,
//                                .5 away from zero (a plus handicap of +2.5 becomes +3, as 2.5 becomes 3).
//   Singles match play           each golfer's PH (100%); the higher receives the difference.
//   Four-ball match play         adjusted_i = CHu_i x 90%; strokes_i = round(adjusted_i - min adjusted) — strokes off
//                                the lowest from unrounded values, rounded once at the end.
//   Foursomes match play         side_i = 50% x (CHu_a + CHu_b); the higher side receives round(side_hi - side_lo).
//   Scrambles                    team = sum(pct_k x CHu_k, lowest first), rounded once.
// The previous calculation (rounded Course Handicap first, every adjusted handicap rounded before differencing) is
// HCP_LEGACY. A tournament records the version it locked its handicaps under (frozen.calc); a locked or finalized
// event keeps its stored values and its version — nothing is recalculated under the new rules behind its back.
export const HCP_CALC = "whs-2024.1";
export const HCP_LEGACY = "legacy";
export type HcpCalc = typeof HCP_CALC | typeof HCP_LEGACY;
export const calcOf = (v: any): HcpCalc => (v === HCP_CALC ? HCP_CALC : HCP_LEGACY);

export type AllowanceFormat = "individual-stroke" | "singles-match" | "fourball-stroke" | "fourball-match" | "foursomes" | "scramble-2" | "scramble-4" | "all-four" | "aggregate-2";
export interface AllowanceRow { format: AllowanceFormat; label: string; pct: number[]; whs: boolean; note: string }
export const WHS_ALLOWANCES: AllowanceRow[] = [
  { format: "individual-stroke", label: "Individual stroke play", pct: [95], whs: true, note: "95% of Course Handicap" },
  { format: "singles-match", label: "Singles match play", pct: [100], whs: true, note: "100%; the higher Playing Handicap receives the difference" },
  { format: "fourball-stroke", label: "Four-ball stroke play", pct: [85], whs: true, note: "85% of each player's Course Handicap" },
  { format: "fourball-match", label: "Four-ball match play", pct: [90], whs: true, note: "90%; strokes off the lowest of the four" },
  { format: "foursomes", label: "Foursomes", pct: [50], whs: true, note: "50% of the combined team Course Handicap" },
  { format: "scramble-2", label: "Scramble (2 players)", pct: [35, 15], whs: true, note: "35% low / 15% high" },
  { format: "scramble-4", label: "Scramble (4 players)", pct: [25, 20, 15, 10], whs: true, note: "25 / 20 / 15 / 10%, low to high" },
  { format: "all-four", label: "All four scores count", pct: [100], whs: true, note: "100% of each player's Course Handicap" },
  { format: "aggregate-2", label: "Two-person aggregate", pct: [95], whs: false, note: "Not in Appendix C: a configurable GS2 committee default" },
];
export const allowanceOf = (f: AllowanceFormat): AllowanceRow => WHS_ALLOWANCES.find((r) => r.format === f)!;

// Nearest whole number, .5 away from zero; never -0.
export function roundWHS(x: number): number { if (!Number.isFinite(x)) return 0; const r = Math.sign(x) * Math.round(Math.abs(x)); return r === 0 ? 0 : r; }

export interface TeeLike { pars?: (number | null)[] | null; rating?: number | null; slope?: number | null }
// The unrounded Course Handicap (and the method used). `holes` is 18 or 9 for a rated tee; "index" when the tee has
// no usable rating/slope (the index stands in for the Course Handicap).
export function courseHandicapU(index: number | null, tee: TeeLike | null): { chu: number; method: "whs18" | "whs9" | "index" } {
  if (index == null || !Number.isFinite(index)) return { chu: 0, method: "index" };
  const pars = (tee?.pars || []).map((p) => Number(p) || 0);
  const par = pars.reduce((a, b) => a + b, 0);
  const rated = !!tee && tee.rating != null && tee.slope != null && tee.slope >= 55 && tee.slope <= 155;
  if (rated && pars.length === 18 && tee!.rating! >= 50) return { chu: index * (tee!.slope! / 113) + (tee!.rating! - par), method: "whs18" };
  if (rated && pars.length === 9 && tee!.rating! < 50) return { chu: (index / 2) * (tee!.slope! / 113) + (tee!.rating! - par), method: "whs9" };
  return { chu: index, method: "index" };
}
export const playingFrom = (chu: number, pct: number): number => roundWHS(chu * pct / 100);

// Match-play strokes per golfer (low method), from unrounded values, rounded once at the end.
export function strokesOffLowest(adjusted: Record<string, number>): Record<string, number> {
  const vals = Object.values(adjusted); const lo = vals.length ? Math.min(...vals) : 0;
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(adjusted)) out[k] = roundWHS(v - lo);
  return out;
}
// Team handicap from the unrounded Course Handicaps: allowances apply lowest first; one rounding at the end.
export function teamHandicapU(chus: number[], pcts: number[]): number {
  const s = [...chus].sort((a, b) => a - b);
  return s.reduce((t, ch, i) => t + ch * (pcts[i] ?? 0) / 100, 0);
}
