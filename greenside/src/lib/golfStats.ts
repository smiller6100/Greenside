// Shared, pure golf-stat tallies. The Ryder Cup uses these for both a single match's summary and
// the aggregated "My Cup Stats"; regular rounds keep their own identical inline copy for now and can
// migrate here later in a separate, tested step. Counts recorded observations only — unknown is never
// counted, a missing gross is never fabricated, and par 3s are excluded from fairways.
import { fairwayOf } from "./fairway";

export type StatTally = { fwHit: number; fwAtt: number; girC: number; girElig: number; putts: number; puttsN: number };
export const emptyTally = (): StatTally => ({ fwHit: 0, fwAtt: 0, girC: 0, girElig: 0, putts: 0, puttsN: 0 });

// Tally one scorecard. `stats` is keyed by hole index → { fir, putts } (either may be absent/null).
export function holeStats(
  holes: { par: number }[],
  gross: (number | null)[],
  stats: Record<number, { fir?: boolean | string | null; fwMiss?: string; putts?: number | null }>,
): StatTally {
  const t = emptyTally();
  holes.forEach((h, i) => {
    const cell = stats[i] || {};
    const g = gross[i];
    // Fairways: par-4+ only, and only when FIR was actually recorded.
    // Read through the shared fairway rule (lib/fairway) so Cup and personal Stats agree on hit/miss/unknown.
    const fw = fairwayOf(cell);
    if (h.par >= 4 && fw !== null) { t.fwAtt++; if (fw === "hit") t.fwHit++; }
    // GIR needs a real gross AND recorded putts; uses gross − putts, never net.
    if (g != null && cell.putts != null) { t.girElig++; if (g - cell.putts <= h.par - 2) t.girC++; }
    // Putts: recorded holes only (0 is valid; missing stays missing).
    if (cell.putts != null) { t.putts += cell.putts; t.puttsN++; }
  });
  return t;
}

// Combine raw counters across matches (never average match-level percentages).
export const addTally = (a: StatTally, b: StatTally): StatTally => ({
  fwHit: a.fwHit + b.fwHit, fwAtt: a.fwAtt + b.fwAtt,
  girC: a.girC + b.girC, girElig: a.girElig + b.girElig,
  putts: a.putts + b.putts, puttsN: a.puttsN + b.puttsN,
});

// "60% (3/5)" or "—" when there are no eligible observations (a real 0/5 is 0%, not "—").
export const pctLabel = (n: number, d: number): string => (d > 0 ? `${Math.round((n / d) * 100)}% (${n}/${d})` : "—");
