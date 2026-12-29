// Add a past round — the one card behind screens/ImportRound.tsx, outdoor or simulator. Pure and unit-tested.
// Everything is keyed by hole number and nothing is converted when the Simulator round switch, the holes or the kind of
// entry changes: a mode only decides what is SHOWN and SAVED. So turning anything back brings back what was entered.
import type { CoursePick } from "../components/CoursePicker";
import { attachCourseToRound, buildImportedRound, editImportedRound, findDuplicate, reviewFromRound, type ReviewModel } from "./scorecardImport";
import { draftFromRecord, draftFromReview, draftFromScan, draftProblem, emptyDraft, findSimDuplicate, recordFromDraft, reviewFromDraft, sideCount, sideHoles, withCourse, type Side, type SimDraft } from "./simDraft";
import type { SimScan } from "./simCard";
import { grossRange, isSimTotalOnly, isSimulator, parRange } from "./simRecord";
import { statIssueOf } from "./statValidity";

type OfRow = "scores" | "unsure" | "stats" | "gross" | "parTotal";
export type PastRow = Pick<SimDraft, OfRow> & { name: string };
export type PastCard = Omit<SimDraft, OfRow> & {
  rows: PastRow[]; me: number | null;     // every golfer on a scanned card, and which one is the viewer
  nums: number[] | null;                  // the holes of a layout that is not 18 / front 9 / back 9 (a six-hole course, three nines)
  pick: CoursePick | null;                // the course as chosen: what an outdoor round counts with
};

const LAYOUT = { "18": "18", front: "front9", back: "back9" } as const;
export const partOf = (s: Side) => LAYOUT[s];
const sideOf = (nums: number[]): Side | null => (["18", "front", "back"] as const).find((s) => { const h = sideHoles(s); return h.length === nums.length && h.every((n, i) => n === nums[i]); }) || null;
const rowOf = (d: SimDraft, name: string): PastRow => ({ name, scores: d.scores, unsure: d.unsure, stats: d.stats, gross: d.gross, parTotal: d.parTotal });
const cardOf = (d: SimDraft, rows: PastRow[], me: number | null): PastCard => { const { scores: _a, unsure: _b, stats: _c, gross: _d, parTotal: _e, ...rest } = d; return { ...rest, rows, me, nums: null, pick: null }; };
const marked = (r: PastRow) => Object.keys(r.scores).length > 0 || Object.keys(r.unsure).length > 0;

export const holesOf = (c: PastCard, sim: boolean): number[] => (!sim && c.nums && c.mode !== "total" ? c.nums : sideHoles(c.side));
export const draftOf = (c: PastCard, row = c.me ?? 0): SimDraft => { const { rows, me: _m, nums: _n, pick: _p, ...rest } = c; const { name: _r, ...own } = rows[row]; return { ...rest, layout: ["18", "front9", "back9"].includes(rest.layout || "") || (!rest.layout && rest.side === "back") ? LAYOUT[rest.side] : rest.layout, ...own }; };

// ---- ways in -----------------------------------------------------------------------------------------------------------
export const newCard = (side: Side, name: string): PastCard => cardOf(emptyDraft(side), [rowOf(emptyDraft(), name)], 0);
export function chooseMe(c: PastCard, me: number): PastCard { const r = c.rows[me]; return { ...c, me, mode: marked(r) ? "holes" : r.gross ? "total" : c.mode }; }
const only = (c: PastCard): PastCard => (c.rows.length === 1 ? chooseMe(c, 0) : c);
export function cardFromSimScan(scan: SimScan): PastCard {
  const all = scan.players.map((_, i) => draftFromScan(scan, i));
  return only(cardOf(all[0], all.map((d, i) => rowOf(d, scan.players[i].name || `Golfer ${i + 1}`)), null));
}
/** A finished card read for an outdoor round: its columns are the holes the golfer said were played. */
export function cardFromReview(rv: ReviewModel, side: Side): PastCard {
  const nums = sideHoles(side), at: ReviewModel = { ...rv, players: rv.players.map((p) => ({ ...p, cells: p.cells.map((x, i) => ({ ...x, hole: nums[i] ?? x.hole })) })) };
  return only({ ...cardOf({ ...emptyDraft(side), course: rv.course }, at.players.map((p, i) => rowOf(draftFromReview(at, i, null, {}, null), p.name)), null) });
}
export const isRoundTotal = (r: any): boolean => !!r && !r.sim && !!r.totalOnly && typeof r.totalOnly.gross === "number" && (r.totalOnly.holes === 9 || r.totalOnly.holes === 18);
/** The saved card with the par the golfer typed, for display only. It is kept beside the card, so no handicap or statistic uses it. */
export const withTypedPar = <T,>(r: T): T => { const p = (r as any)?.enteredPar; return p && Array.isArray((r as any).course) ? { ...r, course: (r as any).course.map((h: any) => ({ ...h, par: h.par ?? p[h.num] ?? null })) } : r; };
const byNum = (course: any[], k: string): Record<number, number> => Object.fromEntries(course.filter((h) => h && h[k] != null).map((h) => [h.num, h[k]]));
/** A saved round reopened for correction. null = this screen cannot edit it. */
export function cardFromRecord(r: any): PastCard | null {
  if (isSimulator(r)) { const d = draftFromRecord(r); return d && cardOf(d, [rowOf(d, String(r.players?.[0]?.name || "You"))], 0); }
  const pick = (course: any[]): CoursePick | null => { const has = (k: string) => course.some((h) => h && h[k] != null); return r.courseId || has("par")
    ? { id: r.courseId || null, version: r.courseVersion || null, name: String(r.courseName || r.name || ""), holeNums: course.map((h) => h.num), pars: has("par") ? course.map((h) => h.par ?? null) : null, parsComplete: !!r.parKnown,
      si: has("si") ? course.map((h) => h.si ?? null) : null, yards: has("yards") ? course.map((h) => h.yards ?? null) : null, teeName: r.teeName || undefined, rating: r.teeRating ?? null, slope: r.teeSlope ?? null, layout: r.courseLayout || undefined, holes: course.length } as CoursePick : null; };
  const own = { course: String(r?.courseName || r?.name || ""), courseId: r?.courseId || null, layout: r?.courseLayout || null, teeName: r?.teeName || null };
  if (isRoundTotal(r) && r.imported) {
    const t = r.totalOnly, side: Side = t.holes === 18 ? "18" : r.courseLayout === "back9" ? "back" : "front";
    const d: SimDraft = { ...emptyDraft(side), ...own, course: String(r.courseName || ""), mode: "total", gross: String(t.gross), parTotal: t.par != null ? String(t.par) : "" };
    return { ...cardOf(d, [rowOf(d, String(r.players?.[0]?.name || "You"))], 0), pick: r.courseId ? { ...pick([])!, holeNums: sideHoles(side), holes: t.holes } : null };
  }
  const rv = reviewFromRound(r); if (!rv) return null;
  const nums = rv.players[0].cells.map((x) => x.hole), side = sideOf(nums), course: any[] = Array.isArray(r.course) ? r.course : [];
  const typed = r.enteredPar && typeof r.enteredPar === "object" ? Object.fromEntries(Object.entries(r.enteredPar).filter(([, v]) => typeof v === "number").map(([n, v]) => [Number(n), v as number])) : null;
  const d: SimDraft = { ...emptyDraft(side || "18"), ...own, par: typed || byNum(course, "par"), si: byNum(course, "si"), yards: byNum(course, "yards"), parFrom: typed ? "hand" : course.some((h) => h?.par != null) ? "course" : "" };
  const ids: string[] = r.players.map((p: any) => p.id);
  const rows = rv.players.map((p, i) => ({ ...rowOf(draftFromReview(rv, i, null, {}, null), p.name), stats: JSON.parse(JSON.stringify((r.stats || {})[ids[i]] || {})) }));
  return { ...cardOf(d, rows, Math.max(0, ids.indexOf(r.me))), nums: side ? null : nums, pick: pick(course) };
}

// ---- the course --------------------------------------------------------------------------------------------------------
/** The chosen course cut to the holes shown. The rating and slope belong to the holes they were given for, and are never
 *  carried to others; a hole the course does not have stays without par. */
export function pickFor(c: PastCard, nums: number[]): CoursePick | null {
  const p = c.pick; if (!p) return null;
  if (p.holeNums.length === nums.length && p.holeNums.every((n, i) => n === nums[i])) return p;
  const side = sideOf(nums); if (side && p.sides) return p.sides[LAYOUT[side]];
  const cut = (a: (number | null)[] | null) => { const v = a && nums.map((n) => a[p.holeNums.indexOf(n)] ?? null); return v && v.some((x) => x != null) ? v : null; };
  const pars = cut(p.pars);
  return { ...p, holeNums: nums, holes: nums.length, pars, si: cut(p.si), yards: cut(p.yards), parsComplete: !!pars && pars.every((x) => x != null), rating: null, slope: null, teeTotal: null, layout: side ? LAYOUT[side] : p.layout };
}
/** What the golfer typed (or the card printed) instead of the course's own par: shown, but an outdoor round does not count with it. */
export function ownPar(c: PastCard, nums: number[]): boolean {
  const vp = pickFor(c, nums); if (!nums.some((n) => c.par[n] != null)) return false;
  if (!vp?.pars) return true;
  return c.parFrom === "hand" && nums.some((n, i) => (c.par[n] ?? null) !== (vp.pars![i] ?? null));
}
export type ShownHole = { num: number; par: number | null; si: number | null; yards: number | null };
export function shownHoles(c: PastCard, sim: boolean): ShownHole[] {
  const nums = holesOf(c, sim), vp = sim ? null : pickFor(c, nums), own = sim || ownPar(c, nums);
  return nums.map((n, i) => ({ num: n, par: (own ? c.par[n] : vp?.pars?.[i]) ?? null, si: vp?.si?.[i] ?? c.si[n] ?? null, yards: vp?.yards?.[i] ?? c.yards[n] ?? null }));
}

export type CoursePlan = { pick: CoursePick; nums: number[]; move: boolean; drops: number[]; changed: boolean; ask: boolean };
/** What choosing this course would do to the scores already entered; `ask` = the golfer decides first. */
export function planCourse(c: PastCard, pick: CoursePick, sim: boolean, scanned: boolean): CoursePlan {
  const cur = holesOf(c, sim), has = (n: number) => c.rows.some((r) => r.scores[n] != null), typed = cur.some(has);
  const nums = pick.id == null ? cur : sim ? sideHoles(sideOf(pick.holeNums) || (pick.holeNums.length === 9 ? "front" : "18")) : pick.holeNums;
  // Columns 1-9 typed or read before any course was known, and the course says those were its holes 10-18.
  const move = !c.pick && cur[0] === 1 && nums[0] !== 1 && !nums.some((n) => c.rows.some((r) => r.scores[n] != null || r.stats[n]));
  const drops = move ? [] : cur.filter((n) => has(n) && !nums.includes(n)), changed = !!c.pick && (pick.id ?? null) !== (c.pick.id ?? null) && typed;
  return { pick, nums, move, drops, changed, ask: drops.length > 0 || changed || (move && scanned && typed) };
}
export function setCourse(c: PastCard, plan: CoursePlan, sim: boolean): PastCard {
  const { pick, nums, move } = plan, side = sideOf(nums);
  const shift = <T,>(o: Record<number, T>): Record<number, T> => { const out = { ...o }; const cur = holesOf(c, sim); nums.forEach((n, i) => { delete out[n]; if (o[cur[i]] !== undefined) out[n] = o[cur[i]]; delete out[cur[i]]; }); return out; };
  const rows = move ? c.rows.map((r) => ({ ...r, scores: shift(r.scores), unsure: shift(r.unsure), stats: shift(r.stats) })) : c.rows;
  const whole = pick.sides?.["18"] || pick;                                          // so 18 / front / back can still be changed here
  const d = withCourse({ ...draftOf(c), parFrom: !sim && pick.pars && c.parFrom === "hand" ? "" : c.parFrom }, whole);
  return { ...c, rows, course: d.course, courseId: d.courseId, layout: pick.id ? pick.layout || null : null, teeName: d.teeName, par: d.par, si: d.si, yards: d.yards, parFrom: d.parFrom, pick, side: side || c.side, nums: side || sim ? null : nums };
}
// One golfer's row with a score or a statistic of a hole changed (also a simulator round being played).
export const withScore = <R extends Pick<PastRow, "scores" | "unsure">>(r: R, n: number, v: number | null): R => { const scores = { ...r.scores }, unsure = { ...r.unsure }; delete unsure[n]; if (v == null) delete scores[n]; else scores[n] = Math.max(1, Math.min(20, v)); return { ...r, scores, unsure }; };
export const withStat = <R extends Pick<PastRow, "stats">>(r: R, n: number, fn: (c: any) => void): R => { const c = { ...(r.stats[n] || {}) }; fn(c); const stats = { ...r.stats }; if (Object.keys(c).length) stats[n] = c; else delete stats[n]; return { ...r, stats }; };
export const withPar = <C extends Pick<SimDraft, "par" | "parUnsure" | "parFrom">>(c: C, shown: ShownHole[], n: number, v: number | null): C => { const par = { ...c.par }; for (const h of shown) if (h.par != null) par[h.num] = h.par; if (v == null) delete par[n]; else par[n] = v; return { ...c, par, parUnsure: false, parFrom: "hand" }; };
/** Total only starts from the card when every hole shown is filled in, and follows it until the golfer types a total. */
const added = (r: PastRow, side: Side) => { const n = sideHoles(side); return n.every((h) => r.scores[h] != null) ? String(n.reduce((t, h) => t + r.scores[h], 0)) : ""; };
const withGross = (c: PastCard, fn: (r: PastRow) => string): PastCard => ({ ...c, rows: c.rows.map((r, i) => (i === c.me ? { ...r, gross: fn(r) } : r)) });
export function setMode(c: PastCard, mode: SimDraft["mode"]): PastCard {
  if (c.mode === mode) return c;
  return { ...withGross(c, (r) => (mode === "total" ? r.gross || added(r, c.side) : r.gross === added(r, c.side) ? "" : r.gross)), mode };
}
export const setSide = (c: PastCard, side: Side): PastCard => ({ ...(c.mode === "total" ? withGross(c, (r) => (!r.gross || r.gross === added(r, c.side) ? added(r, side) : r.gross)) : c), side, nums: null });

// ---- saving ------------------------------------------------------------------------------------------------------------
export function pastProblem(c: PastCard, sim: boolean, dateISO: string, todayISO: string): string {
  const total = c.mode === "total", nums = holesOf(c, sim), rows = c.me != null && (sim || total) ? [c.rows[c.me]] : c.rows;
  const flagged = total ? 0 : rows.reduce((t, r) => t + nums.filter((n) => r.unsure[n]).length, 0);
  if (flagged) return `Check the highlighted ${flagged === 1 ? "score" : "scores"} first.`;
  const bad = total ? [] : nums.filter((n) => rows.some((r) => statIssueOf(r.scores[n] ?? null, r.stats[n])));
  if (bad.length) return `Putts are more than strokes on hole ${bad.join(", ")}. Fix the strokes or the putts.`;
  if (c.me == null) return "Choose which golfer is you.";
  const mine = c.rows[c.me];
  if (!total && !nums.some((n) => mine.scores[n] != null)) return "Enter at least one score.";
  // The rest (totals, date) reads the same for every round; a hole card was checked above.
  return draftProblem(total ? draftOf(c) : { ...draftOf(c), side: "18", scores: { 1: 4 }, unsure: {}, stats: {} }, dateISO, todayISO);
}
export type SaveAs = { whenTs: number; name: string; acct?: string; orig?: any; attach?: boolean; code?: string };
/** The record to save. A simulator round is sealed (lib/simRecord.ts); an outdoor one is what an imported round always was. */
export function recordOf(c: PastCard, sim: boolean, o: SaveAs, now = Date.now()): any | null {
  if (c.me == null) return null;
  if (sim) return recordFromDraft(draftOf(c), o, now);
  const nums = holesOf(c, false), vp = pickFor(c, nums), own = ownPar(c, nums), each = c.rows.map((r, i) => reviewFromDraft(draftOf(c, i), r.name, nums));
  const at = { whenTs: o.whenTs, acct: o.acct, courseId: vp?.id && !/^osm_/.test(String(vp.id)) ? vp.id : null, version: vp?.version ?? null, teeName: vp?.teeName ?? null, layout: vp?.layout ?? null, where: vp?.where ?? null, nines: vp?.nines ?? null };
  if (c.mode === "total") {
    const n = sideCount(c.side), row = c.rows[c.me], gross = Number(row.gross), par = row.parTotal.trim() ? Number(row.parTotal) : null, [lo, hi] = grossRange(n), [pl, ph] = parRange(n);
    if (!Number.isInteger(gross) || gross < lo || gross > hi || (par != null && (par < pl || par > ph))) return null;
    const id = o.orig ? o.orig.me : "ip1", blank = buildImportedRound({ course: c.course, holes: n, players: [], anyUncertain: false }, at);
    const { enteredPar: _p, ...keep } = o.orig ? { ...o.orig, editedAt: now, restore: undefined } : { code: o.code || blank.code };
    // No hole is known, so none is stored: every reader, an older app too, lists the round and counts it nowhere.
    return { ...blank, ...keep, savedAt: o.orig ? Math.max(now, (Number(o.orig.savedAt) || 0) + 1) : now, playedAt: o.whenTs, endedAt: o.whenTs, me: id, players: [{ id, name: row.name }], name: blank.name, courseName: c.course,
      courseId: blank.courseId, courseVersion: blank.courseVersion, courseLayout: vp?.layout || LAYOUT[c.side], teeName: blank.teeName, teeRating: undefined, teeSlope: undefined, course: [], holeNums: [], scores: {}, stats: {}, parKnown: false, handicapExcluded: true, totalOnly: { holes: n, gross, ...(par != null ? { par } : {}) } };
  }
  const review: ReviewModel = { course: c.course, holes: nums.length, players: each.map((x) => x.review.players[0]), anyUncertain: false };
  const rec = buildImportedRound(review, { ...at, code: o.code, meIndex: c.me, coursePars: own ? null : vp?.pars ?? null, courseSI: vp?.si ?? null, courseYards: vp?.yards ?? null, rating: vp?.rating ?? null, slope: vp?.slope ?? null, stats: Object.fromEntries(each.map((x, i) => [i, x.stats])) });
  if (vp?.fromMap) rec.cardFrom = "map";
  if (own) rec.enteredPar = Object.fromEntries(nums.filter((n) => c.par[n] != null).map((n) => [n, c.par[n]]));
  rec.savedAt = now;
  if (!o.orig) return rec;
  return o.attach ? attachCourseToRound(o.orig, rec, now) : editImportedRound(o.orig, rec, { whenTs: o.whenTs, courseChosen: !!c.pick }, now);
}

// ---- the same round twice ----------------------------------------------------------------------------------------------
const day = (t: number) => new Date(t).toDateString(), loose = (s: unknown) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const sameName = (a: unknown, b: unknown) => { const x = loose(a), y = loose(b); return !x || !y || x === y || x.includes(y) || y.includes(x); };
const grossOf = (r: any): { holes: number; gross: number } | null => { if (isRoundTotal(r)) return r.totalOnly; const n = Array.isArray(r.course) ? r.course.length : 0, v = Object.values((r.scores || {})[r.me] || {}).map(Number); return n && v.length === n ? { holes: n, gross: v.reduce((a, b) => a + b, 0) } : null; };
/** A saved round that looks like this one. `update` = it may be replaced by this entry (never a round played in GS2, and
 *  never a hole-by-hole card by a bare total). */
export function findPastDuplicate(c: PastCard, rec: any, sim: boolean, rounds: any[]): { round: any; update: boolean; holes: boolean } | null {
  const mineToo = (rounds || []).filter((r) => r && r.code !== rec.code && (!rec.acct || !r.acct || r.acct === rec.acct));
  if (sim) { const r = findSimDuplicate(rec, mineToo); const holes = !!r && c.mode === "total" && !isSimTotalOnly(r); return r && { round: r, update: !holes, holes }; }
  const out = mineToo.filter((r) => !isSimulator(r) && !r.hidden), total = isRoundTotal(rec);
  let hit: any = null;
  if (!total) { const nums: number[] = rec.holeNums, code = findDuplicate({ courseId: rec.courseId || null, course: rec.courseName, layout: rec.courseLayout || null, whenTs: rec.playedAt, meName: c.rows[c.me!].name, acct: rec.acct || null, holeNums: nums, scores: nums.map((n) => rec.scores[rec.me]?.[n] ?? null) }, out); hit = code ? out.find((r) => r.code === code) : null; }
  const g = grossOf(rec);
  if (!hit && g) hit = out.find((r) => (total || isRoundTotal(r)) && day(r.playedAt || r.endedAt || r.savedAt || 0) === day(rec.playedAt) && grossOf(r)?.holes === g.holes && grossOf(r)?.gross === g.gross && sameName(r.courseName || r.name, rec.courseName)) || null;
  if (!hit) return null;
  const holes = total && !isRoundTotal(hit);
  return { round: hit, holes, update: !holes && hit.source === "import" && (hit.acct || undefined) === (rec.acct || undefined) };
}
