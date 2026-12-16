// WS-H — personal Stats derivations (pure, no DOM; unit-tested in worker/stats_fairway_test.mjs and
// exercised on the running app by ux/stats_fairway_test.mjs).
//
// Input is ALWAYS the already-eligible individual set (history.eligibleForIndividualStats over the settled
// rounds): team-ball/scramble/foursomes, provisional, hidden, cancelled, test-env and par-less rounds never get
// here, and the set is de-duplicated by canonical identity (one played round + participant = one record), so
// a round that is both an everyday round and league-linked counts exactly once.
//
// Fairway rules (one rule everywhere — the Cup's golfStats.holeStats uses the same fairwayOf reading):
//   - Opportunity = a par 4/5 (par >= 4) hole where a fairway RESULT was recorded. Par 3s are never counted.
//   - Result is read through lib/fairway.fairwayOf: hit | left | right | miss (recorded miss, direction
//     unknown — fir=false with no fwMiss). A missing fir is NOT RECORDED and never enters a denominator.
//   - `unrecorded` counts par 4/5 holes that were SCORED but have no fairway result, so the screen can say
//     how much is missing instead of silently treating it as a miss.
import { fairwayOf } from "./fairway";
import { validHoleStat } from "./statValidity";
import { sourceOf, playedAtOf, type RoundRecord, type Source } from "./history";

export type FairwayTally = { hit: number; left: number; right: number; miss: number; opps: number; unrecorded: number; par3: number };
export const emptyFairway = (): FairwayTally => ({ hit: 0, left: 0, right: 0, miss: 0, opps: 0, unrecorded: 0, par3: 0 });
export const addFairway = (a: FairwayTally, b: FairwayTally): FairwayTally => ({
  hit: a.hit + b.hit, left: a.left + b.left, right: a.right + b.right, miss: a.miss + b.miss,
  opps: a.opps + b.opps, unrecorded: a.unrecorded + b.unrecorded, par3: a.par3 + b.par3,
});

// One round's fairway tally for its participant. `course` = [{num, par}], scores/stats keyed by hole num.
export function fairwayTally(course: any[], scores: Record<string, any>, stats: Record<string, any>): FairwayTally {
  const t = emptyFairway();
  for (const h of course || []) {
    const par = Number(h && h.par);
    const scored = scores && scores[h.num] != null && scores[h.num] !== "";
    if (par === 3) { if (scored) t.par3++; continue; }
    if (!(par >= 4)) continue;                       // unknown par: not a fairway opportunity
    // WS-SV — an unresolved hole (putts > strokes) has no trustworthy fairway result either: not counted.
    const vs = validHoleStat(scores ? scores[h.num] : null, stats ? stats[h.num] : null);
    if (vs.excluded) continue;
    const v = fairwayOf(vs.cell);
    if (v === null) { if (scored) t.unrecorded++; continue; }
    t.opps++;
    if (v === "hit") t.hit++; else if (v === "left") t.left++; else if (v === "right") t.right++; else t.miss++;
  }
  return t;
}

export type RM = {
  id: string; date: number; name: string; code: string; courseName: string; source: Source;
  hp: number; gross: number; par: number; toPar: number; toPar18: number;
  fw: FairwayTally; girC: number; girElig: number; putts: number; puttsN: number;
  byPar: Record<number, { d: number; n: number }>; ended: boolean;
  dist: { eagle: number; birdie: number; par: number; bogey: number; dbl: number };
  putt1: number; putt3: number; scrTries: number; scrMade: number;
  statExcluded: number;   // WS-SV — holes with unresolved statistics (putts > strokes), left out of every stat figure
};

export function roundMetrics(r: RoundRecord): RM | null {
  const course: any[] = (r as any).course || []; const sc = ((r as any).scores || {})[String(r.me)] || {}; const st = ((r as any).stats || {})[String(r.me)] || {};
  let gross = 0, par = 0, hp = 0, girC = 0, girElig = 0, putts = 0, puttsN = 0;
  let putt1 = 0, putt3 = 0, scrTries = 0, scrMade = 0, statExcluded = 0;
  const byPar: Record<number, { d: number; n: number }> = { 3: { d: 0, n: 0 }, 4: { d: 0, n: 0 }, 5: { d: 0, n: 0 } };
  const dist = { eagle: 0, birdie: 0, par: 0, bogey: 0, dbl: 0 };
  for (const h of course) {
    const raw = sc[h.num]; const s = raw == null || raw === "" ? null : Number(raw);
    // WS-SV — shared validity rule: an unresolved hole keeps its strokes (score) but contributes no statistics.
    const vs = validHoleStat(raw, st[h.num]); if (vs.excluded) statExcluded++;
    const cl = vs.cell || {};
    if (s != null && Number.isFinite(s)) {
      gross += s; par += h.par; hp++; const b = byPar[h.par]; if (b) { b.d += s - h.par; b.n++; }
      const rel = s - h.par;
      if (rel <= -2) dist.eagle++; else if (rel === -1) dist.birdie++; else if (rel === 0) dist.par++; else if (rel === 1) dist.bogey++; else dist.dbl++;
    }
    if (s != null && cl.putts != null) {
      girElig++; const gir = s - cl.putts <= h.par - 2; if (gir) girC++;
      if (!gir) { scrTries++; if (s <= h.par) scrMade++; } // scrambling: saved par after missing the green
    }
    if (cl.putts != null) { putts += cl.putts; puttsN++; if (cl.putts <= 1) putt1++; if (cl.putts >= 3) putt3++; }
  }
  if (hp === 0) return null;
  const norm = 18 / hp;
  return { id: `${r.code}:${r.me}`, date: playedAtOf(r) || 0, name: (r as any).name || r.code, code: r.code, courseName: (r as any).courseName || "", source: sourceOf(r),
    hp, gross, par, toPar: gross - par, toPar18: (gross - par) * norm, fw: fairwayTally(course, sc, st), girC, girElig, putts, puttsN, byPar, ended: !!r.endedAt,
    dist, putt1, putt3, scrTries, scrMade, statExcluded };
}

// ---- filters ---------------------------------------------------------------------------------------
export type RangeKey = "all" | "30" | "90" | "365";
export type KindKey = "all" | "casual" | "import" | "league" | "outing" | "tournament" | "cup";
export type StatsFilter = { range: RangeKey; kind: KindKey; course: string };
export const DEFAULT_FILTER: StatsFilter = { range: "all", kind: "all", course: "" };
export const RANGE_LABEL: Record<RangeKey, string> = { all: "All time", "30": "Last 30 days", "90": "Last 90 days", "365": "Last 12 months" };
export const KIND_LABEL: Record<KindKey, string> = { all: "All formats", casual: "Casual", import: "Imported", league: "League", outing: "Outing", tournament: "Tournament", cup: "Ryder Cup" };
export const isFiltered = (f: StatsFilter) => f.range !== "all" || f.kind !== "all" || !!f.course;

export function filterRounds(rms: RM[], f: StatsFilter, now: number): RM[] {
  const from = f.range === "all" ? 0 : now - Number(f.range) * 86400000;
  return rms.filter((r) => (f.range === "all" || (r.date && r.date >= from))
    && (f.kind === "all" || r.source === f.kind)
    && (!f.course || r.courseName === f.course));
}
// Options that actually have data (so a filter never offers an always-empty choice).
export function filterOptions(rms: RM[]): { kinds: KindKey[]; courses: string[] } {
  const kinds = new Set<KindKey>(); const courses = new Set<string>();
  for (const r of rms) { if (r.source in KIND_LABEL) kinds.add(r.source as KindKey); if (r.courseName) courses.add(r.courseName); }
  return { kinds: (["casual", "import", "league", "outing", "tournament", "cup"] as KindKey[]).filter((k) => kinds.has(k)), courses: [...courses].sort((a, b) => a.localeCompare(b)) };
}

export const pct = (n: number, d: number): number | null => (d > 0 ? Math.round((n / d) * 100) : null);
