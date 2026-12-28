// B5 — personal bests & performance highlights (pure, unit-tested). Derived ONLY from the golfer's own
// eligible rounds (the same stats-eligible set used elsewhere), so nothing here counts a scramble, a
// provisional/hidden round, or another player's scores. Returns nulls when there isn't enough data — never
// a fabricated "record".
import { eligibleForGrossStats, isHandicapExcluded, wholeHoles, type RoundRecord, type Env } from "./history";

export type RoundMetrics = {
  code: string; when: number; course: string;
  holesPlayed: number; gross: number; toPar: number;
  whole: 0 | 9 | 18; // a complete nine or eighteen (history.wholeHoles); 0 = an incomplete round, which sets no round record
  birdies: number; eagles: number; pars: number;
  parKnown: boolean; // true only when EVERY scored hole has a real par — gates to-par/birdie/eagle use
};

// The viewer's own metrics for one round (viewer = r.me). GROSS counts every scored hole (par not required);
// to-par/birdie/eagle are computed only from holes with a real par, and parKnown is false if ANY scored hole
// lacks par (a gross-only import) — so a null par is never treated as zero.
export function roundMetrics(r: RoundRecord): RoundMetrics | null {
  const me = (r as any).me as string | undefined;
  const scores = me ? ((r as any).scores || {})[me] : null;
  const course = Array.isArray((r as any).course) ? (r as any).course : [];
  if (!scores || !course.length) return null;
  let gross = 0, toPar = 0, played = 0, birdies = 0, eagles = 0, pars = 0, parMissing = false; const on: number[] = [];
  for (const h of course) {
    const v = scores[h.num]; if (v == null || v === "") continue; on.push(Number(h.num));
    const par = Number(h.par);
    played++; gross += v;
    if (par >= 3 && par <= 6) { const rel = v - par; toPar += rel; if (rel <= -2) eagles++; else if (rel === -1) birdies++; else if (rel === 0) pars++; }
    else parMissing = true;
  }
  if (!played) return null;
  return { code: (r as any).code, when: (r as any).endedAt || (r as any).savedAt || 0, course: (r as any).courseName || (r as any).name || "",
    holesPlayed: played, whole: wholeHoles(course.map((h: any) => Number(h.num)), on), gross, toPar, birdies, eagles, pars, parKnown: !parMissing };
}

export type PersonalBests = {
  rounds: number;
  bestGross18: RoundMetrics | null;   // lowest total on a full 18
  bestToPar18: RoundMetrics | null;   // lowest to-par on a full 18
  bestGross9: RoundMetrics | null;    // lowest total on a 9-hole round
  mostBirdies: RoundMetrics | null;   // most birdies-or-better in one complete round
  firstEagle: RoundMetrics | null;    // earliest round containing an eagle (one hole: any round)
};

export function personalBests(rounds: RoundRecord[], env: Env = "prod"): PersonalBests {
  // Gross set includes completed gross-only imports; par-dependent metrics use only the parKnown subset.
  // WS-CUPSTATS: personal bests are STROKE-PLAY records — match play (conceded holes / putts) is excluded, the
  // same score-integrity rule that keeps Cup matches out of the handicap. Cup matches still feed performance Stats.
  const ms = eligibleForGrossStats(rounds, env).filter((r) => !isHandicapExcluded(r)).map(roundMetrics).filter((m): m is RoundMetrics => !!m);
  const pk = ms.filter((m) => m.parKnown);
  const full18 = ms.filter((m) => m.whole === 18);
  const nine = ms.filter((m) => m.whole === 9);
  const pk18 = pk.filter((m) => m.whole === 18);
  const minBy = <T>(arr: T[], val: (t: T) => number): T | null => arr.length ? arr.reduce((b, x) => (val(x) < val(b) ? x : b), arr[0]) : null;
  const maxBy = <T>(arr: T[], val: (t: T) => number): T | null => arr.length ? arr.reduce((b, x) => (val(x) > val(b) ? x : b), arr[0]) : null;
  const eagleRounds = pk.filter((m) => m.eagles > 0).sort((a, b) => a.when - b.when);
  return {
    rounds: ms.length,
    bestGross18: minBy(full18, (m) => m.gross),   // gross — par not required
    bestGross9: minBy(nine, (m) => m.gross),      // gross — par not required
    bestToPar18: minBy(pk18, (m) => m.toPar),     // par-dependent — parKnown only
    mostBirdies: maxBy(pk.filter((m) => m.whole > 0 && m.birdies + m.eagles > 0), (m) => m.birdies + m.eagles),
    firstEagle: eagleRounds[0] || null,
  };
}
