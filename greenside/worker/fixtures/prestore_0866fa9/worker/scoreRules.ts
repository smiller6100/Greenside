// WS-SV — server-side score/statistic integrity rules for GolfRound (everyday, outing, league-linked and
// tournament rounds). Pure helpers over the round `state`, so GolfRound.ts only calls them (hotspot file).
//
// 1. Validity (one design everywhere — see src/lib/statValidity.ts): an edit that would make a hole's putts
//    exceed its recorded strokes is REJECTED with a structured reason the client turns into the fix prompt:
//      putts edit   -> "putts-exceed"          { strokes, putts }   (putts > recorded strokes)
//      strokes edit -> "strokes-below-putts"   { strokes, putts }   (strokes < recorded putts)
//    Unknown strokes impose no constraint; clearing strokes never touches putts; nothing is erased to fit.
//
// 2. Score permission != statistic permission (mirrors the Ryder Cup rule). Being authorized to enter another
//    golfer's STROKES (group scoring) does not let a scorer change or clear a statistic that golfer, or an
//    organizer/round admin, recorded. A scorer may FILL an unrecorded statistic, and may change/clear one they
//    recorded themselves. Provenance lives in state.statBy[pid][hole][key] = "own" | "admin" | "g:<scorer>".
//    A recorded value with no provenance (written before this rule) is protected the same way: only the golfer
//    or an admin may change it.
import { strokesBelowPutts, puttsAboveStrokes } from "../src/lib/statValidity.ts";

export type SvReject = { error: "strokes-below-putts" | "putts-exceed"; strokes: number; putts: number };
type Who = { pid: string; coord: boolean; verified: boolean };

const num = (v: any): number | null => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
export const recordedPutts = (state: any, pid: string, hole: number): number | null => num(state?.stats?.[pid]?.[hole]?.putts);
export const recordedStrokes = (state: any, pid: string, hole: number): number | null => num(state?.scores?.[pid]?.[hole]);

// A strokes write (null = clear, which is always allowed).
export function svScoreCheck(state: any, pid: string, hole: number, strokes: number | null): SvReject | null {
  if (strokes == null) return null;
  const putts = recordedPutts(state, pid, hole);
  return putts != null && strokesBelowPutts(strokes, putts) ? { error: "strokes-below-putts", strokes, putts } : null;
}
// A putts write (null = clear, always allowed).
export function svPuttsCheck(state: any, pid: string, hole: number, putts: number | null): SvReject | null {
  if (putts == null) return null;
  const strokes = recordedStrokes(state, pid, hole);
  return strokes != null && puttsAboveStrokes(putts, strokes) ? { error: "putts-exceed", strokes, putts } : null;
}

// Who is writing a statistic for `pid`: the golfer, an admin (round coordinator / organizer token), or another
// authorized scorer. On a managed outing the golfer must hold their verified credential; on a casual round the
// declared identity is the round's trust model (anyone with the code may score), so a declared self counts.
export function svStatRole(who: Who, state: any, pid: string): string {
  if (who.pid && who.pid === pid && (who.verified || !state?.outing)) return "own";
  if (who.coord) return "admin";
  return "g:" + (who.pid || "-");
}

// "" when allowed, else "stat-owner".
export function svStatPermit(role: string, state: any, pid: string, hole: number, key: string): string {
  if (role === "own" || role === "admin") return "";
  const cell = state?.stats?.[pid]?.[hole];
  const has = key === "fir" ? cell?.fir != null : cell?.putts != null;
  if (!has) return "";                                   // filling an unrecorded statistic
  const by = state?.statBy?.[pid]?.[hole]?.[key];
  return by === role ? "" : "stat-owner";                // only the scorer who recorded it may change/clear it
}

// Record provenance after a successful statistic write.
export function svStampStat(state: any, pid: string, hole: number, key: string, role: string): void {
  const cell = state?.stats?.[pid]?.[hole];
  const cleared = key === "fir" ? cell?.fir == null : cell?.putts == null;
  state.statBy = state.statBy || {};
  const byP = (state.statBy[pid] = state.statBy[pid] || {});
  const c = { ...(byP[hole] || {}) };
  if (cleared) delete c[key]; else c[key] = role;
  if (Object.keys(c).length) byP[hole] = c; else delete byP[hole];
  if (!Object.keys(byP).length) delete state.statBy[pid];
}

// Committee / organizer corrections (tournament "correct"): validate the RESULTING strokes + putts together.
// `putts` undefined = keep the recorded putts, null = clear them, n = set them (same audited correction).
export function svCorrection(state: any, pid: string, hole: number, strokes: number | null, putts: number | null | undefined): SvReject | null {
  const p = putts === undefined ? recordedPutts(state, pid, hole) : putts;
  return strokes != null && p != null && strokesBelowPutts(strokes, p) ? { error: "strokes-below-putts", strokes, putts: p } : null;
}
export function svApplyCorrection(state: any, pid: string, hole: number, putts: number | null | undefined): void {
  if (putts === undefined) return;
  state.stats = state.stats || {}; state.stats[pid] = state.stats[pid] || {};
  const cell = { ...(state.stats[pid][hole] || {}) };
  if (putts == null) delete cell.putts; else cell.putts = putts;
  if (Object.keys(cell).length) state.stats[pid][hole] = cell; else delete state.stats[pid][hole];
  svStampStat(state, pid, hole, "putts", "admin");
}
