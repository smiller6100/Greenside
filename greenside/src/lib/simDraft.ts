// Simulator golf — the round being entered (screens/ImportRound.tsx, SimRound.tsx): a scanned card or an empty one, corrected by the
// golfer, and only then a record. Pure and unit-tested. Everything is keyed by hole number, so switching between 18,
// front 9 and back 9 loses nothing until the round is saved.
import { cleanSim, grossRange, isSimTotalOnly, isSimulator, openSim, parRange, sealSim, simSettings, stampSim, type SimInfo, type SimStat } from "./simRecord";
import type { SimScan } from "./simCard";
import { findDuplicate, normalizeScan, type ReviewModel } from "./scorecardImport";
import { statIssueOf } from "./statValidity";

export type Side = "18" | "front" | "back";
type ByHole<T> = Record<number, T>;
export type SimDraft = {
  course: string; courseId: string | null; layout: string | null; teeName: string | null;
  side: Side; mode: "holes" | "total";
  par: ByHole<number>; si: ByHole<number>; yards: ByHole<number>;
  scores: ByHole<number>; unsure: ByHole<true>; stats: ByHole<SimStat>;
  parUnsure: boolean; parFrom: "" | "card" | "course" | "hand";
  gross: string; parTotal: string;
  platform: string; putting: "" | "played" | "auto"; gimmies: boolean; mulligans: boolean;
};
export const emptyDraft = (side: Side = "18"): SimDraft => ({ course: "", courseId: null, layout: null, teeName: null, side, mode: "holes", par: {}, si: {}, yards: {}, scores: {}, unsure: {}, stats: {}, parUnsure: false, parFrom: "", gross: "", parTotal: "", platform: "", putting: "", gimmies: false, mulligans: false });
export const sideHoles = (s: Side): number[] => Array.from({ length: s === "18" ? 18 : 9 }, (_, i) => (s === "back" ? 10 : 1) + i);
export const sideCount = (s: Side): 9 | 18 => (s === "18" ? 18 : 9);

const from = <T,>(nums: number[], a: (T | null | undefined)[] | null | undefined): ByHole<T> => { const o: ByHole<T> = {}; nums.forEach((n, i) => { const v = a?.[i]; if (v != null) o[n] = v as T; }); return o; };

/** The reply of the scan route. A server that does not know simulator cards yet answers with the finished-card shape. */
export function asSimScan(raw: any): SimScan | null {
  if (raw?.kind === "sim" && Array.isArray(raw.players) && raw.players.length) return raw as SimScan;
  if (!Array.isArray(raw?.players)) return null;
  const rv = normalizeScan(raw, { holes: raw.holes === 9 ? 9 : 18 }); if (!rv.players.length) return null;
  const nums = rv.players[0].cells.map((c) => c.hole), none = nums.map(() => null);
  return { kind: "sim", course: rv.course, platform: "", date: null, holes: nums.length === 9 ? 9 : 18, holeNums: nums, par: none, si: none, yards: none, parTotal: null, parUnsure: false,
    players: rv.players.map((p) => ({ name: p.name, scores: p.cells.map((c) => c.value), unsure: p.cells.map((c) => c.uncertain), putts: none, fir: none, gir: none, total: null, toPar: null, notes: [] })) };
}
/** One golfer's row of a read card as a draft. Nobody else's result is carried into it. */
export function draftFromScan(scan: SimScan, row: number): SimDraft {
  const p = scan.players[row]; const nums = scan.holeNums;
  const side: Side = nums.length ? (nums.length === 18 ? "18" : nums[0] >= 10 ? "back" : "front") : scan.holes === 9 ? "front" : "18";
  const d: SimDraft = { ...emptyDraft(side), course: scan.course, platform: scan.platform, mode: nums.length && p.scores.some((v, i) => v != null || p.unsure[i]) ? "holes" : "total", par: from(nums, scan.par), si: from(nums, scan.si), yards: from(nums, scan.yards), scores: from(nums, p.scores), parUnsure: scan.parUnsure };
  if (Object.keys(d.par).length) d.parFrom = "card";
  nums.forEach((n, i) => {
    if (p.unsure[i]) d.unsure[n] = true;
    const c: SimStat = {}; if (p.putts[i] != null) c.putts = p.putts[i]!;
    const f = p.fir[i]; if (f === "hit") c.fir = true; else if (f) { c.fir = false; if (f === "left") c.fwMiss = "L"; else if (f === "right") c.fwMiss = "R"; }
    if (p.gir[i] != null) c.gir = p.gir[i]!;
    if (Object.keys(c).length) d.stats[n] = c;
  });
  if (p.total != null) d.gross = String(p.total);
  if (scan.parTotal != null) d.parTotal = String(scan.parTotal); else if (d.mode === "total" && p.total != null && p.toPar != null) d.parTotal = String(p.total - p.toPar);
  return d;
}
/** A stored simulator round, reopened for correction. */
export function draftFromRecord(r: any): SimDraft | null {
  if (!isSimulator(r)) return null;
  const s = r.sim as SimInfo; const nums = (s.course || []).map((h) => h.num);
  const d = emptyDraft(s.holes === 18 ? "18" : nums[0] >= 10 || (s.totalOnly && r.courseLayout === "back9") ? "back" : "front");
  const pick = (k: "par" | "si" | "yards") => from<number>(nums, s.course.map((h) => h[k]));
  Object.assign(d, { course: String(r.courseName || ""), courseId: r.courseId || null, layout: r.courseLayout || null, teeName: r.teeName || null, platform: s.platform || "", putting: s.putting || "", gimmies: !!s.gimmies, mulligans: !!s.mulligans });
  if (s.totalOnly) return { ...d, mode: "total", gross: String(s.gross ?? ""), parTotal: s.par != null ? String(s.par) : "" };
  const par = pick("par");
  return { ...d, par, si: pick("si"), yards: pick("yards"), parFrom: Object.keys(par).length ? "card" : "", scores: from(nums, nums.map((n) => s.scores[n])), stats: JSON.parse(JSON.stringify(s.stats || {})) };
}
/** A course chosen from the course list fills in what the card did not say; a printed card stays as printed. */
export function withCourse(d: SimDraft, pick: { id: string | null; name: string; holeNums: number[]; pars: (number | null)[] | null; si: (number | null)[] | null; yards: (number | null)[] | null; teeName?: string; layout?: string | null }): SimDraft {
  const nums = pick.holeNums; const keep = d.parFrom === "card" || d.parFrom === "hand"; const typed = Object.keys(d.scores).length > 0 || d.parFrom === "card";
  const usual = nums.length === 18 ? "18" : nums.length === 9 && nums[0] >= 10 ? "back" : "front";
  const fill = (old: ByHole<number>, a: (number | null)[] | null) => (keep ? { ...from<number>(nums, a), ...old } : from<number>(nums, a));
  const par = fill(d.par, pick.pars);
  return { ...d, course: pick.name, courseId: pick.id, layout: pick.layout || null, teeName: pick.teeName || null, side: typed ? d.side : (usual as Side), par, si: fill(d.si, pick.si), yards: fill(d.yards, pick.yards), parFrom: keep ? d.parFrom : Object.keys(par).length ? "course" : "" };
}

// ---- a golfer's row as an outdoor review and back (lib/pastCard.ts) ------------------------------------------------------
type Pick9 = { id: string | null; name: string; holeNums: number[]; pars: (number | null)[] | null; si: (number | null)[] | null; yards: (number | null)[] | null; teeName?: string; layout?: string | null };
export function draftFromReview(rv: ReviewModel, row: number, pick: Pick9 | null, stats: ByHole<SimStat>, kept: SimDraft | null): SimDraft {
  const cells = rv.players[row]?.cells || []; const nums = cells.map((c) => c.hole);
  let d: SimDraft = { ...(kept || emptyDraft()), course: rv.course, side: nums.length === 18 ? "18" : nums[0] >= 10 ? "back" : "front", scores: {}, unsure: {}, stats: {} };
  if (pick) d = { ...withCourse({ ...d, parFrom: "" }, { ...pick, name: rv.course || pick.name }), side: d.side };
  for (const c of cells) { if (c.value != null) d.scores[c.hole] = c.value; else if (c.uncertain) d.unsure[c.hole] = true; if (stats[c.hole]) d.stats[c.hole] = { ...stats[c.hole] }; }
  if (cells.some((c) => c.value != null)) d.mode = "holes";
  return d;
}
export function reviewFromDraft(d: SimDraft, name: string, nums: number[] = sideHoles(d.side)): { review: ReviewModel; stats: ByHole<SimStat>; pick: any } {
  const row = (o: ByHole<number>) => (nums.some((n) => o[n] != null) ? nums.map((n) => o[n] ?? null) : null);
  const pars = row(d.par); const stats: ByHole<SimStat> = {};
  for (const n of nums) if (d.stats[n]) { const { gir: _g, ...c } = d.stats[n]; if (Object.keys(c).length) stats[n] = c; }   // an outdoor round works its greens out from the putts
  return { stats, review: { course: d.course, holes: nums.length, anyUncertain: nums.some((n) => d.unsure[n]), players: [{ name, cells: nums.map((n) => ({ hole: n, value: d.scores[n] ?? null, uncertain: !!d.unsure[n] })) }] },
    pick: d.courseId || pars ? { id: d.courseId, version: null, name: d.course, holeNums: nums, pars, parsComplete: !!pars && pars.every((p) => p != null), si: row(d.si), yards: row(d.yards), teeName: d.teeName || undefined, layout: d.layout || undefined, holes: nums.length } : null };
}

const num = (s: string): number | null => (/^\d{1,3}$/.test(s.trim()) ? Number(s) : null);
export const draftTotal = (d: SimDraft): { total: number; played: number; blank: number[] } => { const nums = sideHoles(d.side); const got = nums.filter((n) => d.scores[n] != null); return { total: got.reduce((t, n) => t + d.scores[n], 0), played: got.length, blank: nums.filter((n) => d.scores[n] == null) }; };
export const puttIssues = (d: SimDraft): number[] => (d.mode === "holes" ? sideHoles(d.side).filter((n) => statIssueOf(d.scores[n] ?? null, d.stats[n])) : []);
/** What still stops the round from being saved, in the golfer's words. Blank holes do not. */
export function draftProblem(d: SimDraft, dateISO: string, todayISO: string): string {
  const n = sideCount(d.side);
  if (d.mode === "total") {
    const g = num(d.gross), [lo, hi] = grossRange(n); if (g == null) return "Enter your total score."; if (g < lo || g > hi) return `Check the total for ${n} holes.`;
    const p = num(d.parTotal), [pl, ph] = parRange(n); if (d.parTotal.trim() && (p == null || p < pl || p > ph)) return `Check the par for ${n} holes.`;
  } else {
    const look = sideHoles(d.side).filter((h) => d.unsure[h]); if (look.length) return `Check the highlighted ${look.length === 1 ? "score" : "scores"} first.`;
    const bad = puttIssues(d); if (bad.length) return `More putts than strokes on hole ${bad.join(", ")}.`;
    if (!draftTotal(d).played) return "Enter at least one score.";
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateISO)) return "Choose the date you played.";
  if (dateISO > todayISO) return "The date is in the future.";
  return "";
}
export function simOf(d: SimDraft, open = false): SimInfo | null {
  const settings = { platform: d.platform, ...(d.putting ? { putting: d.putting } : {}), ...(d.gimmies ? { gimmies: true } : {}), ...(d.mulligans ? { mulligans: true } : {}) };
  if (d.mode === "total") return cleanSim({ holes: sideCount(d.side), totalOnly: true, gross: num(d.gross), par: num(d.parTotal), ...settings });
  const stats: ByHole<SimStat> = {}; for (const h of sideHoles(d.side)) if (d.stats[h] && d.scores[h] != null) stats[h] = d.stats[h];
  return cleanSim({ holes: sideCount(d.side), course: sideHoles(d.side).map((h) => ({ num: h, par: d.par[h] ?? null, si: d.si[h] ?? null, yards: d.yards[h] ?? null })), scores: d.scores, stats, ...settings, ...(open ? { open: true } : {}) });
}
/** The record to save. `orig` = the round being corrected or updated: it keeps its identity and wins on every device.
 *  `open` = still being played (lib/simLive.ts). */
export function recordFromDraft(d: SimDraft, o: { whenTs: number; name: string; acct?: string; orig?: any; code?: string; open?: boolean }, now = Date.now()): any | null {
  const card = simOf(d, !!o.open && d.mode === "holes"); if (!card) return null;
  const sim = stampSim(card, isSimulator(o.orig) ? o.orig.sim : null, now, o.orig?.savedAt);
  const base = o.orig ? { ...o.orig, savedAt: Math.max(now, (Number(o.orig.savedAt) || 0) + 1), editedAt: now, restore: undefined } : { code: o.code || `sim_${Math.random().toString(36).slice(2, 10)}${now.toString(36).slice(-4)}`, savedAt: now, env: "prod", me: "ip1", players: [{ id: "ip1", name: o.name }], acct: o.acct };
  return sealSim({ ...base, courseName: d.course, courseId: d.courseId, courseLayout: d.layout, teeName: d.teeName, playedAt: o.whenTs, endedAt: o.whenTs }, sim);
}

const day = (t: number) => { const x = new Date(t); return `${x.getFullYear()}-${x.getMonth()}-${x.getDate()}`; };
const loose = (s: unknown) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const grossOf = (r: any): number | null => { const s = r.sim as SimInfo; if (s.totalOnly) return s.gross ?? null; const v = Object.values(s.scores || {}); return v.length === s.holes ? v.reduce((a, b) => a + b, 0) : null; };
/** A simulator round already in history that is the same round: same day and course with agreeing holes, or the same total. */
export function findSimDuplicate(rec: any, rounds: any[]): any | null {
  const others = (rounds || []).filter((r) => isSimulator(r) && !r.hidden && r.code !== rec.code);
  const mine = openSim<any>(rec);
  if (!isSimTotalOnly(rec)) {
    const nums: number[] = mine.course.map((h: any) => h.num);
    const code = findDuplicate({ courseId: rec.courseId || null, course: rec.courseName, layout: null, whenTs: rec.playedAt, meName: "", acct: rec.acct, holeNums: nums, scores: nums.map((n) => mine.scores[rec.me][n] ?? null) }, others.filter((r) => !isSimTotalOnly(r)).map((r) => openSim(r)));
    if (code) return others.find((r) => r.code === code) || null;
  }
  const g = grossOf(rec); if (g == null) return null;
  return others.find((r) => {
    if (!isSimTotalOnly(rec) && !isSimTotalOnly(r)) return false;       // two full cards were compared hole by hole above
    if (rec.acct && r.acct && rec.acct !== r.acct || day(r.playedAt || r.endedAt) !== day(rec.playedAt) || r.sim.holes !== rec.sim.holes || grossOf(r) !== g) return false;
    const a = loose(rec.courseName), b = loose(r.courseName); return !a || !b || a === b || a.includes(b) || b.includes(a);
  }) || null;
}
export { simSettings };
