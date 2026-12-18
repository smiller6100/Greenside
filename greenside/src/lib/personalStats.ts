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
//   - STATS-CI — ONE denominator for every fairway percentage: `opps` (scored par 4/5 holes with a valid recorded
//     result). Hit + missed left + missed right + missed (side unknown) = opps, so the four percentages add to 100.
//     The most-common-miss line uses its own, stated denominator: misses WITH a recorded side (left + right), and is
//     shown only from MISS_SIDE_MIN of them.
import { fairwayOf } from "./fairway";
import { validHoleStat } from "./statValidity";
import { sourceOf, playedAtOf, type RoundRecord, type Source } from "./history";

// STATS-CI — `invalid` counts par 4/5 fairway entries that cannot be trusted and are left out of every figure:
// a result on a hole with no recorded score (nothing to attach the tee shot to), an unrecognised stored value, or a
// hole whose statistics are unresolved (putts > strokes, lib/statValidity). It is reported, never silently dropped.
export type FairwayTally = { hit: number; left: number; right: number; miss: number; opps: number; unrecorded: number; par3: number; invalid: number };
export const emptyFairway = (): FairwayTally => ({ hit: 0, left: 0, right: 0, miss: 0, opps: 0, unrecorded: 0, par3: 0, invalid: 0 });
export const addFairway = (a: FairwayTally, b: FairwayTally): FairwayTally => ({
  hit: a.hit + b.hit, left: a.left + b.left, right: a.right + b.right, miss: a.miss + b.miss,
  opps: a.opps + b.opps, unrecorded: a.unrecorded + b.unrecorded, par3: a.par3 + b.par3, invalid: (a.invalid || 0) + (b.invalid || 0),
});

// One round's fairway tally for its participant. `course` = [{num, par}], scores/stats keyed by hole num.
export function fairwayTally(course: any[], scores: Record<string, any>, stats: Record<string, any>): FairwayTally {
  const t = emptyFairway();
  for (const h of course || []) {
    const par = Number(h && h.par);
    const scored = scores && scores[h.num] != null && scores[h.num] !== "";
    if (par === 3) { if (scored) t.par3++; continue; }
    if (!(par >= 4)) continue;                       // unknown par: not a fairway opportunity
    const raw = stats ? stats[h.num] : null;
    const entered = !!raw && raw.fir !== undefined && raw.fir !== null;   // something was stored as a fairway result
    // WS-SV — an unresolved hole (putts > strokes) has no trustworthy fairway result either: not counted.
    const vs = validHoleStat(scores ? scores[h.num] : null, raw);
    if (vs.excluded) { if (entered) t.invalid++; continue; }
    const v = fairwayOf(vs.cell);
    if (v === null) { if (entered) t.invalid++; else if (scored) t.unrecorded++; continue; }   // STATS-CI: unknown value = invalid
    if (!scored) { t.invalid++; continue; }                                // STATS-CI: a result on an unscored hole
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

// ---- STATS-CI: the fairway summary the Stats screen renders (pure, unit-tested) -------------------------
export const SMALL_SAMPLE = 20;     // fewer fairway results than this: percentages carry a small-sample note
export const MISS_SIDE_MIN = 5;     // misses with a recorded side needed before a "most common miss" is named
export type FairwayKey = "left" | "hit" | "right" | "miss";
export type MissTendency =
  | { kind: "side"; side: "left" | "right"; n: number; of: number; pct: number; unknown: number }
  | { kind: "even"; each: number; unknown: number }
  | { kind: "need"; have: number; need: number }
  | { kind: "none" };
export type FairwaySummary = {
  opps: number; hitPct: number | null;
  rows: { k: FairwayKey; label: string; n: number; pct: number | null }[];   // spatial order: left, hit, right; then side unknown
  misses: number; sideKnown: number; tendency: MissTendency; small: boolean;
  excluded: { unrecorded: number; invalid: number; par3: number };
};
export function fairwaySummary(fw: FairwayTally): FairwaySummary {
  const misses = fw.left + fw.right + fw.miss, sideKnown = fw.left + fw.right;
  let tendency: MissTendency = { kind: "none" };
  if (misses > 0) {
    if (sideKnown < MISS_SIDE_MIN) tendency = { kind: "need", have: sideKnown, need: MISS_SIDE_MIN };
    else if (fw.left === fw.right) tendency = { kind: "even", each: fw.left, unknown: fw.miss };
    else { const side = fw.left > fw.right ? "left" : "right"; const n = Math.max(fw.left, fw.right);
      tendency = { kind: "side", side, n, of: sideKnown, pct: pct(n, sideKnown) as number, unknown: fw.miss }; }
  }
  return {
    opps: fw.opps, hitPct: pct(fw.hit, fw.opps),
    rows: [
      { k: "left", label: "Missed left", n: fw.left, pct: pct(fw.left, fw.opps) },
      { k: "hit", label: "Hit", n: fw.hit, pct: pct(fw.hit, fw.opps) },
      { k: "right", label: "Missed right", n: fw.right, pct: pct(fw.right, fw.opps) },
      { k: "miss", label: "Missed, side unknown", n: fw.miss, pct: pct(fw.miss, fw.opps) },
    ],
    misses, sideKnown, tendency, small: fw.opps > 0 && fw.opps < SMALL_SAMPLE,
    excluded: { unrecorded: fw.unrecorded, invalid: fw.invalid || 0, par3: fw.par3 },
  };
}
