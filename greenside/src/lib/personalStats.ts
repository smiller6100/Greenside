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
import { holesFor } from "./teeCat.ts"; // tee categories: a golfer's own card
import { validHoleStat } from "./statValidity";
import { courseIdent, nameTown } from "./playedLayout";
import { playedAsOf, playedAtOf, wholeHoles, type RoundRecord, type PlayedAs } from "./history";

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
  id: string; date: number; name: string; code: string; courseName: string; source: PlayedAs;
  courseKey: string; // P11 — canonical course identity: "c:<catalog id>" (merges resolved), "n:<name|town>" without a catalog id (lib/playedLayout), or "u:<round>" when neither is known
  courseWhere?: string; courseKnown?: boolean; // known: the key is an identity, not just a name
  hp: number; gross: number; par: number; toPar: number; toPar18: number;
  fw: FairwayTally; girC: number; girElig: number; putts: number; puttsN: number;
  byPar: Record<number, { d: number; n: number }>; ended: boolean;
  dist: { eagle: number; birdie: number; par: number; bogey: number; dbl: number };
  putt1: number; putt3: number; scrTries: number; scrMade: number;
  statExcluded: number;   // WS-SV — holes with unresolved statistics (putts > strokes), left out of every stat figure
  holes: number;          // STATS9 — holes on the round's card (9 or 18 usually)
  kind: RoundKind;        // STATS9 — full 18 / full 9 / partial (never extrapolated into a "best round")
  excl: Exclusion[];      // STATS9 — every left-out entry, named with its hole and reason (for the correction path)
};

// STATS9 — what a played round IS, from the holes that were actually scored: a whole eighteen, a whole nine (a nine-hole card,
// the front or the back nine, a named nine), or PARTIAL. Nine scores scattered over an eighteen are a partial round.
// Partial rounds feed per-hole performance only: never "best round", never an average per round.
export type RoundKind = "full18" | "full9" | "partial";
export const roundKindOf = (card: number[], played: number[]): RoundKind => { const n = wholeHoles(card, played); return n === 18 ? "full18" : n === 9 ? "full9" : "partial"; };
export type ExclusionReason = "putts-exceed" | "fairway-unscored" | "fairway-unreadable";
export type Exclusion = { code: string; name: string; date: number; hole: number; reason: ExclusionReason; strokes: number | null; putts: number | null };
export const EXCLUSION_TEXT: Record<ExclusionReason, string> = {
  "putts-exceed": "more putts than strokes recorded",
  "fairway-unscored": "a fairway result on a hole with no score",
  "fairway-unreadable": "a fairway value that can't be read",
};

export function roundMetrics(r: RoundRecord): RM | null {
  const course: any[] = holesFor<any>(r as any, String(r.me)); const sc = ((r as any).scores || {})[String(r.me)] || {}; const st = ((r as any).stats || {})[String(r.me)] || {};
  let gross = 0, par = 0, hp = 0, girC = 0, girElig = 0, putts = 0, puttsN = 0;
  let putt1 = 0, putt3 = 0, scrTries = 0, scrMade = 0, statExcluded = 0; const on: number[] = [];
  const byPar: Record<number, { d: number; n: number }> = { 3: { d: 0, n: 0 }, 4: { d: 0, n: 0 }, 5: { d: 0, n: 0 } };
  const dist = { eagle: 0, birdie: 0, par: 0, bogey: 0, dbl: 0 };
  for (const h of course) {
    const raw = sc[h.num]; const s = raw == null || raw === "" ? null : Number(raw);
    // WS-SV — shared validity rule: an unresolved hole keeps its strokes (score) but contributes no statistics.
    const vs = validHoleStat(raw, st[h.num]); if (vs.excluded) statExcluded++;
    const cl = vs.cell || {};
    if (s != null && Number.isFinite(s)) {
      gross += s; par += h.par; hp++; on.push(Number(h.num)); const b = byPar[h.par]; if (b) { b.d += s - h.par; b.n++; }
      const rel = s - h.par;
      if (rel <= -2) dist.eagle++; else if (rel === -1) dist.birdie++; else if (rel === 0) dist.par++; else if (rel === 1) dist.bogey++; else dist.dbl++;
    }
    if (s != null && cl.putts != null) {
      girElig++; const gir = s - cl.putts <= h.par - 2; if (gir) girC++;
      if (!gir) { scrTries++; if (s <= h.par) scrMade++; } // scrambling: saved par after missing the green
    } else if (s != null && typeof cl.gir === "boolean") { girElig++; if (cl.gir) girC++; } // a simulator card that printed greens but no putts
    if (cl.putts != null) { putts += cl.putts; puttsN++; if (cl.putts <= 1) putt1++; if (cl.putts >= 3) putt3++; }
  }
  if (hp === 0) return null;
  const norm = 18 / hp;
  const excl: Exclusion[] = [];
  const date = playedAtOf(r) || 0, name = (r as any).name || (r as any).courseName || r.code;
  for (const h of course) {
    const raw = sc[h.num], cell = st[h.num]; if (!cell) continue;
    const strokes = raw == null || raw === "" ? null : Number(raw); const putts = cell.putts == null ? null : Number(cell.putts);
    const base = { code: r.code, name, date, hole: Number(h.num), strokes, putts };
    if (validHoleStat(raw, cell).excluded) { excl.push({ ...base, reason: "putts-exceed" }); continue; }
    if (!(Number(h.par) >= 4) || cell.fir === undefined || cell.fir === null) continue;
    if (fairwayOf(cell) === null) excl.push({ ...base, reason: "fairway-unreadable" });
    else if (strokes == null) excl.push({ ...base, reason: "fairway-unscored" });
  }
  return { id: `${r.code}:${r.me}`, date: playedAtOf(r) || 0, name: (r as any).name || r.code, code: r.code, courseName: (r as any).courseName || "", source: playedAsOf(r), courseKey: courseKeyOf(r), courseWhere: String((r as any).courseWhere || ""), courseKnown: courseIdent(r as any).known,
    hp, gross, par, toPar: gross - par, toPar18: (gross - par) * norm, fw: fairwayTally(course, sc, st), girC, girElig, putts, puttsN, byPar, ended: !!r.endedAt,
    dist, putt1, putt3, scrTries, scrMade, statExcluded, holes: course.length, kind: roundKindOf(course.map((h: any) => Number(h.num)), on), excl };
}

// ---- STATS9: scoring that never extrapolates a partial round ---------------------------------------------
// Actual results come only from complete rounds of the same length (18 with 18, 9 with 9). Per-hole performance uses
// every scored hole (partial rounds included). A per-18 figure is only ever an explicitly labelled ESTIMATE derived
// from the per-hole average — never presented as a round that was played.
export type ScoringSummary = {
  full18: { n: number; avgToPar: number | null; avgGross: number | null; best: RM | null };
  full9: { n: number; avgToPar: number | null; best: RM | null };
  partial: RM[];
  perHole: { holes: number; toPar: number | null; est18: number | null };
  putting: { holes: number; perHole: number | null; est18: number | null; per18Actual: number | null; per18N: number };
};
export function scoringSummary(rms: RM[]): ScoringSummary {
  const f18 = rms.filter((r) => r.kind === "full18"), f9 = rms.filter((r) => r.kind === "full9");
  const avg = (a: number[]) => (a.length ? a.reduce((t, x) => t + x, 0) / a.length : null);
  const minBy = (a: RM[]) => (a.length ? a.reduce((b, x) => (x.toPar < b.toPar || (x.toPar === b.toPar && x.gross < b.gross) ? x : b), a[0]) : null);
  const holes = rms.reduce((t, r) => t + r.hp, 0), toParSum = rms.reduce((t, r) => t + r.toPar, 0);
  const pH = rms.reduce((t, r) => t + r.puttsN, 0), pS = rms.reduce((t, r) => t + r.putts, 0);
  const p18 = f18.filter((r) => r.puttsN === 18);       // an actual 18-hole putting total needs putts on every hole
  const perHole = holes ? toParSum / holes : null, puttsPH = pH ? pS / pH : null;
  return {
    full18: { n: f18.length, avgToPar: avg(f18.map((r) => r.toPar)), avgGross: avg(f18.map((r) => r.gross)), best: minBy(f18) },
    full9: { n: f9.length, avgToPar: avg(f9.map((r) => r.toPar)), best: minBy(f9) },
    partial: rms.filter((r) => r.kind === "partial"),
    perHole: { holes, toPar: perHole, est18: perHole == null ? null : perHole * 18 },
    putting: { holes: pH, perHole: puttsPH, est18: puttsPH == null ? null : puttsPH * 18, per18Actual: avg(p18.map((r) => r.putts)), per18N: p18.length },
  };
}

// ---- filters ---------------------------------------------------------------------------------------
export type RangeKey = "all" | "30" | "90" | "365";
export type KindKey = "all" | "casual" | "import" | "league" | "outing" | "tournament" | "cup";
export type StatsFilter = { range: RangeKey; kind: KindKey; course: string };
export const DEFAULT_FILTER: StatsFilter = { range: "all", kind: "all", course: "" };
export const RANGE_LABEL: Record<RangeKey, string> = { all: "All time", "30": "Last 30 days", "90": "Last 90 days", "365": "Last 12 months" };
export const KIND_LABEL: Record<KindKey, string> = { all: "All formats", casual: "Casual", import: "Imported", league: "League", outing: "Outing", tournament: "Tournament", cup: "Ryder Cup" };
export const isFiltered = (f: StatsFilter) => f.range !== "all" || f.kind !== "all" || !!f.course;

// P11 — course identity for statistics (lib/playedLayout courseIdent). A catalog id is the identity (two spellings of one
// course are one course); a round without one is keyed by its name + town. Never by name alone across ids: two different
// courses that share a name (a multi-course facility, two towns) stay apart. A round with only a name is a course of its own
// ("u:<round>"): its scores count everywhere, and nothing says it was played where another round of that name was.
export const courseKeyOf = (r: any): string => { const c = courseIdent({ ...(r || {}), courseId: r?.courseId ?? r?.state?.courseId }); return c.known ? c.key : String(r?.courseName || "").trim() ? `u:${r.code || r.savedAt || ""}` : ""; };
export const catalogIdsOf = (rms: RM[]) => [...new Set(rms.filter((r) => r.courseKey.startsWith("c:")).map((r) => r.courseKey.slice(2)))];
/** Apply the catalog's merge resolution ({id: survivorId}). A round without an id joins the ONE catalog course played under
 *  exactly its name AND its town; a name alone proves nothing, and with two candidates it stays on its own. */
export function canonicalizeCourses(rms: RM[], resolved: Record<string, string>): RM[] {
  const out = rms.map((r) => (r.courseKey.startsWith("c:") && resolved[r.courseKey.slice(2)] ? { ...r, courseKey: "c:" + resolved[r.courseKey.slice(2)] } : r));
  const by = new Map<string, Set<string>>();
  for (const r of out) if (r.courseKey.startsWith("c:")) { const n = nameTown(r.courseName, r.courseWhere); if (n) (by.get(n) || by.set(n, new Set()).get(n)!).add(r.courseKey); }
  return out.map((r) => { if (!r.courseKey.startsWith("n:")) return r; const ks = by.get(nameTown(r.courseName, r.courseWhere)); return ks && ks.size === 1 ? { ...r, courseKey: [...ks][0], courseKnown: true } : r; });
}

export function filterRounds(rms: RM[], f: StatsFilter, now: number): RM[] {
  const from = f.range === "all" ? 0 : now - Number(f.range) * 86400000;
  return rms.filter((r) => (f.range === "all" || (r.date && r.date >= from))
    && (f.kind === "all" || r.source === f.kind)
    && (!f.course || r.courseKey === f.course)); // the course itself, never a name
}
const dayOf = (t: number) => (t ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "date not recorded");
// Options that actually have data (so a filter never offers an always-empty choice).
export function filterOptions(rms: RM[]): { kinds: KindKey[]; courses: { key: string; label: string; rounds: number }[] } {
  const kinds = new Set<KindKey>(); const courses = new Map<string, { label: string; date: number; rounds: number; where: string }>();
  for (const r of rms) {
    if (r.source in KIND_LABEL) kinds.add(r.source as KindKey);
    if (!r.courseKey) continue;
    const c = courses.get(r.courseKey); // the most recent name the golfer saw for that course labels it
    if (!c) courses.set(r.courseKey, { label: r.courseName || "Course", date: r.date, rounds: 1, where: r.courseWhere || "" }); else { c.rounds++; c.where ||= r.courseWhere || ""; if (r.date >= c.date && r.courseName) { c.label = r.courseName; c.date = r.date; } }
  }
  const list = [...courses.entries()].map(([key, v]) => ({ key, label: v.label, rounds: v.rounds })), town = (k: string) => courses.get(k)!.where;
  const dup = new Set(list.map((c) => c.label).filter((l, i, a) => a.indexOf(l) !== i));
  // Two courses of one name are told apart by their towns; without a town, by the record; a round that has neither, by its day.
  const towns = list.filter((c) => dup.has(c.label)).map((c) => c.label + "|" + town(c.key)), once = (c: { key: string; label: string }) => !!town(c.key) && towns.filter((t) => t === c.label + "|" + town(c.key)).length === 1;
  for (const [c, own] of list.map((c) => [c, once(c)] as const)) if (dup.has(c.label)) c.label = `${c.label} (${own ? town(c.key) : c.key.startsWith("c:") ? "course " + c.key.slice(-4) : dayOf(courses.get(c.key)!.date)})`;
  const same = new Map<string, number>(); for (const c of list) { const k = same.get(c.label) || 0; same.set(c.label, k + 1); if (k) c.label += `, round ${k + 1}`; } // two such rounds on one day
  return { kinds: (["casual", "import", "league", "outing", "tournament", "cup"] as KindKey[]).filter((k) => kinds.has(k)), courses: list.sort((a, b) => a.label.localeCompare(b.label)) };
}

export const pct = (n: number, d: number): number | null => (d > 0 ? Math.round((n / d) * 100) : null);

// ---- STATS-CI: the fairway summary the Stats screen renders (pure, unit-tested) -------------------------
// STATS9 — owner wording. A recorded miss whose direction was not captured reads "Miss direction not tracked"; a par 4/5
// with no fairway result at all reads "Not tracked". (Internal states are unchanged: hit · missed left · missed right ·
// recorded miss without direction · no recorded result · invalid/unresolved.)
export const MISS_NO_DIR = "Miss direction not tracked";
export const NOT_TRACKED = "Not tracked";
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
      { k: "miss", label: MISS_NO_DIR, n: fw.miss, pct: pct(fw.miss, fw.opps) },
    ],
    misses, sideKnown, tendency, small: fw.opps > 0 && fw.opps < SMALL_SAMPLE,
    excluded: { unrecorded: fw.unrecorded, invalid: fw.invalid || 0, par3: fw.par3 },
  };
}
