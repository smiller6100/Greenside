// WS-SV — ONE rule for score/statistic integrity, shared by every writer (GolfRound, CupEvent, League filing,
// tournament corrections, account/imported history) and every reader (Stats, History, round + Cup summaries).
//
// The invariant: a hole's putts can never exceed its recorded strokes. Unknown (null/absent) is never 0, and
// 0 putts is a real recorded value. Unknown strokes impose no constraint on putts (putts may be recorded first).
//
// Design (applied consistently on the server): an EDIT that would create putts > strokes is REJECTED with a
// structured reason — `putts-exceed` for a putts edit, `strokes-below-putts` for a strokes edit — carrying the
// two values, and the client turns that into the fix prompt (correct strokes / set putts / clear putts). Nothing
// is ever erased to make an edit fit. Data that is ALREADY invalid (written before this rule, or a local draft)
// is an explicit UNRESOLVED state: the scorecard cell is flagged "putts exceed strokes — fix", and the shared
// stats derivation below excludes that hole from every stat-derived metric (GIR, putting, scrambling, fairways)
// until it is fixed. Strokes themselves still count toward the score.

export type StatIssue = "putts-exceed" | "bad-putts" | null;

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
// A stored score value -> number | null (tolerates numeric strings from older snapshots; "" = unknown).
export function strokesOf(raw: unknown): number | null {
  if (raw == null || raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}
// A stored putts value -> number | null. 0 is a real value; null/absent/"" is unknown.
export function puttsOf(cell: any): number | null {
  if (!cell || cell.putts == null || cell.putts === "") return null;
  const n = Number(cell.putts);
  return Number.isFinite(n) ? n : null;
}

// The unresolved issue (if any) of one hole for one golfer.
export function statIssueOf(strokesRaw: unknown, cell: any): StatIssue {
  const p = puttsOf(cell);
  if (p == null) return null;
  if (!Number.isInteger(p) || p < 0 || p > 20) return "bad-putts";
  const s = strokesOf(strokesRaw);
  if (s != null && p > s) return "putts-exceed";
  return null;
}

// Would writing `strokes` to a hole whose recorded putts are `putts` create the invalid combination?
export const strokesBelowPutts = (strokes: unknown, putts: unknown): boolean =>
  isNum(strokes) && isNum(putts) && strokes < putts;
// Would writing `putts` to a hole whose recorded strokes are `strokes` create the invalid combination?
export const puttsAboveStrokes = (putts: unknown, strokes: unknown): boolean =>
  isNum(putts) && isNum(strokes) && putts > strokes;

// The VALID statistic view of one hole: what the stats derivation may count. An unresolved hole contributes
// NO statistics at all (its putts are impossible, so neither its putting, GIR, scrambling nor its fairway
// result can be trusted as entered) — `excluded` says so, so a screen can report it instead of hiding it.
export type ValidHoleStat = { putts: number | null; cell: any; excluded: boolean };
export function validHoleStat(strokesRaw: unknown, cell: any): ValidHoleStat {
  if (!cell) return { putts: null, cell: null, excluded: false };
  if (statIssueOf(strokesRaw, cell)) return { putts: null, cell: null, excluded: true };
  return { putts: puttsOf(cell), cell, excluded: false };
}

// Every unresolved hole of one golfer's card: [{ hole, strokes, putts, issue }]. `scores`/`stats` are keyed by
// hole (number or string; Cup arrays are keyed by index and work the same way).
export type UnresolvedCell = { hole: number; strokes: number | null; putts: number | null; issue: Exclude<StatIssue, null> };
export function unresolvedCells(scores: any, stats: any): UnresolvedCell[] {
  const out: UnresolvedCell[] = [];
  if (!stats || typeof stats !== "object") return out;
  for (const k of Object.keys(stats)) {
    const raw = Array.isArray(scores) ? scores[Number(k)] : scores?.[k];
    const issue = statIssueOf(raw, stats[k]);
    if (issue) out.push({ hole: Number(k), strokes: strokesOf(raw), putts: puttsOf(stats[k]), issue });
  }
  return out.sort((a, b) => a.hole - b.hole);
}

// The fix-prompt text shared by every surface.
export const fixText = (strokes: number | null, putts: number | null): string =>
  `${putts} putt${putts === 1 ? "" : "s"} is more than ${strokes} stroke${strokes === 1 ? "" : "s"}`;
export const FLAG_TEXT = "putts exceed strokes — fix";
