// B5 — personal bests & performance highlights (pure, unit-tested). Derived ONLY from the golfer's own
// eligible rounds (the same stats-eligible set used elsewhere), so nothing here counts a scramble, a
// provisional/hidden round, or another player's scores. Returns nulls when there isn't enough data — never
// a fabricated "record".
import { eligibleForIndividualStats, type RoundRecord, type Env } from "./history";

export type RoundMetrics = {
  code: string; when: number; course: string;
  holesPlayed: number; gross: number; toPar: number;
  birdies: number; eagles: number; pars: number;
};

// The viewer's own metrics for one round (viewer = r.me). Only holes with BOTH a score and a par count.
export function roundMetrics(r: RoundRecord): RoundMetrics | null {
  const me = (r as any).me as string | undefined;
  const scores = me ? ((r as any).scores || {})[me] : null;
  const course = Array.isArray((r as any).course) ? (r as any).course : [];
  if (!scores || !course.length) return null;
  let gross = 0, toPar = 0, played = 0, birdies = 0, eagles = 0, pars = 0;
  for (const h of course) {
    const v = scores[h.num]; const par = Number(h.par) || 0;
    if (v == null || !par) continue;
    gross += v; played++; const rel = v - par; toPar += rel;
    if (rel <= -2) eagles++; else if (rel === -1) birdies++; else if (rel === 0) pars++;
  }
  if (!played) return null;
  return { code: (r as any).code, when: (r as any).endedAt || (r as any).savedAt || 0, course: (r as any).courseName || (r as any).name || "",
    holesPlayed: played, gross, toPar, birdies, eagles, pars };
}

export type PersonalBests = {
  rounds: number;
  bestGross18: RoundMetrics | null;   // lowest total on a full 18
  bestToPar18: RoundMetrics | null;   // lowest to-par on a full 18
  bestGross9: RoundMetrics | null;    // lowest total on a 9-hole round
  mostBirdies: RoundMetrics | null;   // most birdies-or-better in one round
  firstEagle: RoundMetrics | null;    // earliest round containing an eagle
};

export function personalBests(rounds: RoundRecord[], env: Env = "prod"): PersonalBests {
  const ms = eligibleForIndividualStats(rounds, env).map(roundMetrics).filter((m): m is RoundMetrics => !!m);
  const full18 = ms.filter((m) => m.holesPlayed === 18);
  const nine = ms.filter((m) => m.holesPlayed === 9);
  const minBy = <T>(arr: T[], val: (t: T) => number): T | null => arr.length ? arr.reduce((b, x) => (val(x) < val(b) ? x : b), arr[0]) : null;
  const maxBy = <T>(arr: T[], val: (t: T) => number): T | null => arr.length ? arr.reduce((b, x) => (val(x) > val(b) ? x : b), arr[0]) : null;
  const eagleRounds = ms.filter((m) => m.eagles > 0).sort((a, b) => a.when - b.when);
  return {
    rounds: ms.length,
    bestGross18: minBy(full18, (m) => m.gross),
    bestToPar18: minBy(full18, (m) => m.toPar),
    bestGross9: minBy(nine, (m) => m.gross),
    mostBirdies: maxBy(ms.filter((m) => m.birdies + m.eagles > 0), (m) => m.birdies + m.eagles),
    firstEagle: eagleRounds[0] || null,
  };
}
