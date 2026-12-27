// CUP9 — Ryder Cup handicaps under the WHS calculation, versioned per match. PURE (no DOM, storage or network);
// imported by the Cup screens, the board model (cupState) and the CupEvent Durable Object, so the server's lock and
// every client compute from one definition.
//
// What a match locks (worker/CupEvent.ts, the first accepted score of the match):
//   mt.calc      the calculation version ("whs-2024.2" for matches locked by this build; ABSENT for every match locked
//                earlier, which keeps the legacy arithmetic in cup.ts exactly as it was played)
//   mt.lockedCh  each golfer's UNROUNDED Course Handicap for the session's course and tee (4 decimals)
//   mt.lockedHcps the same values rounded once (roundWHS) — what SPAs released before CUP9 read, so a client that has
//                not updated yet still shows sensible strokes (display only; it computes with its legacy arithmetic)
//   sess.calc    the version of the session's first locked match: every later match of that session locks with the
//                same version, so one session never mixes two rules. A session that already had a match locked before
//                CUP9 (no calc) stays legacy for all its matches.
// Nothing here ever recomputes a locked match: after the first score the strokes are fixed for the rest of the match
// (a later handicap or course edit does not move them).
//
// Course Handicap (WHS Rule 6.1; courseHandicapU in whs.ts): index x slope / 113 + (course rating - par) for a rated
// 18-hole tee, the 9-hole equivalent for a rated 9-hole tee. An unrated course uses the index itself (18 holes) or HALF
// the index for a scheduled 9-hole match (the 9-hole handicap the WHS uses; the legacy arithmetic gave a 9-hole match
// the full 18-hole strokes).
import { HCP_CALC, courseHandicapU, roundWHS } from "./whs";
import { hcpUndecided } from "./hcp";

export const CUP_CALC = HCP_CALC;

/** The exact index a golfer entered (one decimal), else the stored whole-number handicap. */
export function cupIndexOf(p: any): number {
  const hx = Number(p?.hx);
  if (p && p.hx != null && Number.isFinite(hx)) return hx;
  const h = Number(p?.hcp);
  return Number.isFinite(h) ? h : 0;
}

/** Unrounded Course Handicap for a golfer on a Cup course snapshot ({holes:[{par}], rating, slope}). */
export function cupCourseHcp(p: any, snap: any): number {
  const idx = cupIndexOf(p);
  const holes: any[] = (snap && snap.holes) || [];
  const pars = holes.map((h: any) => Number(h?.par) || 0);
  const r = courseHandicapU(idx, { pars, rating: snap?.rating ?? null, slope: snap?.slope ?? null });
  const chu = r.method === "index" && holes.length > 0 && holes.length <= 9 ? idx / 2 : r.chu;
  return Math.round(chu * 1e4) / 1e4;
}

/** The version a session uses: its stored version, legacy if a match locked before CUP9, else the current one. */
export function sessionCalc(state: any, sessionId: string): string | null {
  const sess = (state?.sessions || []).find((s: any) => s.id === sessionId);
  if (sess && typeof sess.calc === "string") return sess.calc;
  const legacyLocked = (state?.matches || []).some((m: any) => m.sessionId === sessionId && m.lockedHcps && !m.calc);
  return legacyLocked ? null : CUP_CALC;
}

/** The version one match computes with: what it locked under, else its session's. null = legacy. */
export function matchCalc(state: any, mt: any): string | null {
  if (mt && mt.lockedHcps) return typeof mt.calc === "string" ? mt.calc : null;
  return sessionCalc(state, mt?.sessionId);
}

/** The golfers this match is waiting for: it uses handicaps and nobody has set theirs. A handicap nobody gave is never
 *  taken as 0; the commissioner sets it, or decides that the golfer plays at 0 (`hcp0`). Gross matches wait for nobody,
 *  and a match already locked is never reopened. */
export function hcpWaiting(state: any, mt: any): any[] {
  if (!mt || mt.lockedHcps) return [];
  const sess = (state?.sessions || []).find((s: any) => s.id === mt.sessionId);
  if ((sess?.lockedMethod ?? state?.method) === "gross") return [];
  return (state?.roster || []).filter((p: any) => ((mt.sideA || []).includes(p.id) || (mt.sideB || []).includes(p.id)) && hcpUndecided(p));
}
const played = (mt: any): boolean => !!mt.conc || !!mt.concede || Object.values(mt.scores || {}).some((a: any) => (a || []).some((v: any) => v != null));
/** Server: matches with scores that were waiting for a handicap lock as soon as the last one is decided. */
export function lockDecided(state: any, snapOf: (sessionId: string) => any): void {
  for (const mt of state.matches || []) if (!mt.lockedHcps && played(mt)) { lockMatchHcps(state, mt, snapOf(mt.sessionId)); if (mt.lockedHcps) mt.rev = (mt.rev || 0) + 1; }
}

/** Server: freeze a match's handicap inputs at its first score (idempotent; never changes a locked match). Does nothing
 *  while the match waits for a handicap: its scores are kept and it locks when the commissioner decides. */
export function lockMatchHcps(state: any, mt: any, snap: any): void {
  if (!mt || mt.lockedHcps || hcpWaiting(state, mt).length) return;
  const calc = sessionCalc(state, mt.sessionId);
  const ids: string[] = [...(mt.sideA || []), ...(mt.sideB || [])];
  const byId = (id: string) => (state.roster || []).find((r: any) => r.id === id);
  mt.lockedHcps = {};
  if (calc === CUP_CALC) {
    mt.lockedCh = {};
    for (const id of ids) { const ch = cupCourseHcp(byId(id), snap); mt.lockedCh[id] = ch; mt.lockedHcps[id] = roundWHS(ch); }
    mt.calc = calc;
    const sess = (state.sessions || []).find((s: any) => s.id === mt.sessionId);
    if (sess && typeof sess.calc !== "string") sess.calc = calc;
  } else {
    for (const id of ids) { const p = byId(id); mt.lockedHcps[id] = p ? p.hcp : 0; }
  }
}

/** Allowance wording for the session's format under its version (shown beside the handicap method). */
export function cupAllowanceText(format: string, calc: string | null): string {
  if (calc !== CUP_CALC) return format === "foursomes" ? "Foursomes 50% of the pair's handicaps" : format === "scramble" ? "Scramble 35% low / 15% high" : "Full handicap difference";
  switch (format) {
    case "singles": return "WHS singles: 100%, the higher handicap receives the difference";
    case "fourball": return "WHS four-ball: 90%, strokes off the lowest";
    case "foursomes": return "WHS foursomes: 50% of each pair's combined handicap";
    case "scramble": return "Scramble: 35% low / 15% high";
    default: return "WHS allowance";
  }
}
