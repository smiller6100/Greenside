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
//
// WHS8 — version history (each event keeps the version it locked under; nothing is recalculated behind its back):
//   legacy       events locked before TOUR7: rounded Course Handicap first, every adjusted handicap rounded.
//   whs-2024.1   TOUR7: the unrounded sequence above for individual and match play. Team stroke formats
//                (src/lib/tourTeams.ts teamStrokes) still rounded with Math.round, and a scramble's weighted team
//                handicap was rounded to one decimal and then again (CH 5 and 11.4 at 35/15: 3.46 -> 3.5 -> 4);
//                a foursomes side whose partners recorded different scores took the lower one.
//   whs-2024.2   WHS8 (new events): team strokes rounded ONCE from the unrounded values with roundWHS (3.46 -> 3;
//                plus handicaps .5 away from zero); a foursomes hole whose partners' cards disagree has NO team score
//                until the pair corrects a card or the committee resolves it (src/lib/teamBall.ts).
// The match/Playing Handicap arithmetic is identical in whs-2024.1 and whs-2024.2 (isUnrounded).
export const HCP_CALC = "whs-2024.2";
export const HCP_CALC_1 = "whs-2024.1";
export const HCP_LEGACY = "legacy";
export type HcpCalc = typeof HCP_CALC | typeof HCP_CALC_1 | typeof HCP_LEGACY;
export const calcOf = (v: any): HcpCalc => (v === HCP_CALC ? HCP_CALC : v === HCP_CALC_1 ? HCP_CALC_1 : HCP_LEGACY);
// The unrounded allowance sequence (TOUR7 and later). Anything else (absent, unknown) is legacy.
export const isUnrounded = (v: any): boolean => v === HCP_CALC || v === HCP_CALC_1;
// WHS8 — team strokes rounded once, foursomes conflicts held (whs-2024.2 and later).
export const isTeamExact = (v: any): boolean => v === HCP_CALC;
// WHS8 — how the version is STORED on a locked event (frozen): calc stays "whs-2024.1" (the value every build since
// TOUR7 reads as the unrounded sequence) and `calcRev: 2` marks the whs-2024.2 refinements. A rollback to a build
// before WHS8 therefore still computes these events' Playing Handicaps and matches correctly (it only loses the
// team-rounding and foursomes-conflict refinements); storing "whs-2024.2" in calc would make that build fall back to
// the legacy arithmetic for them.
export const CALC_STAMP = { calc: HCP_CALC_1, calcRev: 2 } as const;
export function eventCalc(fr: { calc?: any; calcRev?: any } | null | undefined): HcpCalc {
  if (!fr) return HCP_CALC;                          // not locked yet: the current version
  if (fr.calc === HCP_CALC || (fr.calc === HCP_CALC_1 && Number(fr.calcRev) >= 2)) return HCP_CALC;
  return calcOf(fr.calc);
}
// WHS8 — what the event view sends as `calc` for match play: SPAs released before WHS8 compare it with
// "whs-2024.1" to choose the unrounded sequence, so they keep reading every unrounded event correctly. The exact
// version travels as `calcV`.
export const wireCalc = (v: any): string => (isUnrounded(v) ? HCP_CALC_1 : HCP_LEGACY);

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

// WHS8 — GS2 allowance defaults by competition. Everyday rounds and casual competitions (outings, small games) play
// at 100% of Course Handicap, unchanged. A NEW organized individual net stroke-play tournament starts at 95% (Appendix
// C); the committee may change it until play starts, and it is locked from then on (worker/tournament.ts INTEGRITY).
// Events created earlier keep the allowance stored with them.
export const ORGANIZED_STROKE_DEFAULT = 95;
export const CASUAL_DEFAULT = 100;
