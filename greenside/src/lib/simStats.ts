// Simulator golf — statistics and records of simulator rounds, kept apart from outdoor golf (pure, unit-tested).
//   - Records and averages compare like with like: 18 with 18, 9 with 9; a partial round is neither.
//   - A round with mulligans never sets a record and is left out of the scoring averages; it is counted and said.
//   - Putts a simulator made for the golfer are not the golfer's putting.
//   - When outdoor and simulator rounds are shown together, only figures with one meaning in both are added up (scoring
//     by hole, fairways, greens). Putting joins them only when every putt was played: no gimmies, no automatic putting.
import { dedupeRecords, envOf, hasUsablePar, playedAtOf, wholeHoles, type Env, type RoundRecord } from "./history";
import { roundMetrics, type RM } from "./personalStats";
import { isSimOpen, isSimulator, openSim, simSettings, type SimInfo } from "./simRecord";

export type SimEntry = { code: string; date: number; course: string; holes: 9 | 18; full: boolean; totalOnly: boolean; gross: number; toPar: number | null; played: number; sim: SimInfo; settings: string[]; round: any };

/** Every finished simulator round in the golfer's history, once each, opened for reading. */
export function simEntries(rounds: RoundRecord[], env: Env = "prod"): SimEntry[] {
  return dedupeRecords(rounds || []).filter((r) => isSimulator(r) && !isSimOpen(r) && !r.hidden && envOf(r) === env).map((r: any) => {
    const sim = r.sim as SimInfo; const scores = Object.values(sim.scores || {}); const totalOnly = sim.totalOnly === true;
    const gross = totalOnly ? Number(sim.gross) : scores.reduce((a, b) => a + b, 0);
    const parDone = !totalOnly && sim.course.every((h) => sim.scores[h.num] == null || h.par != null);
    const par = totalOnly ? sim.par ?? null : parDone ? sim.course.reduce((t, h) => t + (sim.scores[h.num] != null ? (h.par as number) : 0), 0) : null;
    return { code: r.code, date: playedAtOf(r) || 0, course: String(r.courseName || ""), holes: sim.holes, full: totalOnly || wholeHoles(sim.course.map((h) => Number(h.num)), sim.course.filter((h) => sim.scores[h.num] != null).map((h) => Number(h.num))) > 0, totalOnly, gross, toPar: par == null ? null : gross - par, played: totalOnly ? sim.holes : scores.length, sim, settings: simSettings(sim), round: openSim(r) };
  }).sort((a, b) => b.date - a.date);
}
export type SimGroup = { n: number; low: SimEntry | null; avg: number | null };
export type SimBests = { rounds: number; h18: SimGroup; h9: SimGroup; mulligans: number; partial: number };
export function simBests(entries: SimEntry[]): SimBests {
  const fair = entries.filter((e) => e.full && !e.sim.mulligans);
  const group = (holes: number): SimGroup => { const a = fair.filter((e) => e.played === holes); return { n: a.length, low: a.length ? a.reduce((b, e) => (e.gross < b.gross || (e.gross === b.gross && e.date < b.date) ? e : b), a[0]) : null, avg: a.length ? a.reduce((t, e) => t + e.gross, 0) / a.length : null }; };
  return { rounds: entries.length, h18: group(18), h9: group(9), mulligans: entries.filter((e) => e.sim.mulligans).length, partial: entries.filter((e) => !e.full).length };
}
const noPutting = (m: RM): RM => ({ ...m, putts: 0, puttsN: 0, putt1: 0, putt3: 0, scrTries: 0, scrMade: 0 });
/** The hole-by-hole figures of simulator rounds. Total-only rounds have none and are not here. */
export function simMetrics(entries: SimEntry[], mixed: boolean): RM[] {
  const out: RM[] = [];
  for (const e of entries) {
    if (e.totalOnly || e.sim.mulligans || !hasUsablePar(e.round)) continue;
    const m = roundMetrics(e.round); if (!m) continue;
    out.push(e.sim.putting === "auto" || (mixed && e.sim.gimmies) ? noPutting(m) : m);
  }
  return out;
}
