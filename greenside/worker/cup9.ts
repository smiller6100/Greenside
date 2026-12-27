// CUP9 — Ryder Cup concessions, the stopped-match policy and the exact handicap index (pure helpers for CupEvent).
//
// Concessions (Rules of Golf 3.2a(1) hole, 3.2a(4) match — a player may concede the next hole, a hole in progress, or
// the match at any time before it is decided; a concession cannot be declined or withdrawn under the Rules). GS2:
//   concedeHole {matchId, hole, side}   the SIDE concedes that hole: the other side wins it whatever was entered
//                                       (both four-ball partners picked up, or a foursomes/scramble side gave it up).
//   concedeMatch {matchId, side}        the SIDE concedes the match: final, the other side wins the point.
// Who: a golfer of the conceding side (never for the opponents), or the commissioner (any side; audited). A golfer may
// take back a mistaken tap within 10 minutes (the app's safety net for a misplaced touch, recorded in the audit trail);
// after that, and always after the match is final, only the commissioner can change it. Once the Cup is finalized,
// only the commissioner, with a reason. Every change is in the Cup's public audit trail.
//
// Stopped matches (the Cup finalized while a match was under way — rain, darkness): the Rules of Golf leave this to
// the Terms of Competition (Committee Procedures, Section 5A). GS2 asks the commissioner at finalize and records the
// choice on the Cup (`unfinished`): "halve" (½ each — the common convention for an unfinished team-match point) or
// "asis" (the side ahead when play stopped wins the point; all square is halved). Strokes are never re-allocated for
// the shorter match: the match was scheduled over the course's holes, its locked strokes stand. A match nobody started
// is not played (no points). A Cup finalized before CUP9 keeps its stored outcome (stopped matches scored nothing).
import { matchResultFor, rosterIndex } from "../src/lib/cupState.ts";
import { lockMatchHcps } from "../src/lib/cupWhs.ts";

export const CONCEDE_UNDO_MS = 10 * 60000;
type Ctx = { isAdmin: boolean; actorId: string | null; now: number; snapOf: (sessionId: string) => any };
type Out = { ok: true } | { ok: false; reason: string; error: string };
const no = (reason: string, error: string): Out => ({ ok: false, reason, error });

/** The mark a roster entry carries when no handicap was given: hcp stays 0 so everything still computes, and says so. */
export const noHcp = (raw: unknown): { hcpSet?: false } => (raw == null || raw === "" || !Number.isFinite(Number(raw)) ? { hcpSet: false } : {});

/** One decimal exact index next to the whole-number handicap. Returns true when it changed. */
export function setIndex(p: any, raw: unknown): boolean {
  const h = Number(raw);
  if (!p || raw == null || raw === "" || !Number.isFinite(h)) return false;
  delete p.hcpSet; delete p.hcp0;
  const hx = Math.round(Math.max(-10, Math.min(54, h)) * 10) / 10;
  if (p.hx === hx) return false;
  p.hx = hx; return true;
}

function lockForPlay(state: any, mt: any, snapOf: Ctx["snapOf"], now: number) {
  const sess = (state.sessions || []).find((s: any) => s.id === mt.sessionId);
  if (sess && !sess.courseLockedAt) {
    if (!sess.courseId) sess.courseId = state.defaultCourseId || null;
    sess.courseLockedAt = now; sess.lockedMethod = state.method; sess.lockedScoring = state.scoring;
  }
  if (!mt.lockedHcps) lockMatchHcps(state, mt, snapOf(mt.sessionId));
}

export function cupConcede(state: any, data: any, c: Ctx): Out {
  const mt = (state.matches || []).find((m: any) => m.id === data?.matchId);
  if (!mt) return no("no-match", "That match isn't in this Cup.");
  const side = data?.side === "A" || data?.side === "B" ? data.side : null;
  if (!side) return no("bad-side", "Choose the side that concedes.");
  const undo = data?.undo === true;
  const reason = String(data?.reason || "").trim().slice(0, 140);
  if (state.finalizedAt && !c.isAdmin) return no("finalized", "The Cup is final. Only the commissioner can correct it.");
  if (state.finalizedAt && !reason) return no("reason-required", "Add a reason for the correction.");
  const mine = !!c.actorId && (side === "A" ? mt.sideA : mt.sideB).includes(c.actorId);
  if (!c.isAdmin && !mine) return no("not-authorized", "Only a golfer on the conceding side, or the commissioner, can do that.");
  const byId = rosterIndex(state);
  const r = matchResultFor(state, mt, byId);
  const audit = (slot: string, hole: number, from: any, to: any) => {
    state.audit = [...(state.audit || []), { ts: c.now, matchId: mt.id, slot, hole, from, to, reason: reason || (c.isAdmin && !mine ? "Commissioner" : "Conceded by the golfer") }].slice(-60);
  };
  if (data.type === "concedeHole") {
    const hole = Number(data.hole);
    const n = (c.snapOf(mt.sessionId)?.holes || []).length;
    if (!Number.isInteger(hole) || hole < 0 || hole >= n) return no("bad-hole", "That hole isn't in this match.");
    const cur = mt.conc && (mt.conc[hole] ?? mt.conc[String(hole)]);
    if (undo) {
      if (cur !== side) return { ok: true };                                   // nothing to take back (idempotent)
      if (r.final && !c.isAdmin) return no("match-final", "The match is decided. Ask the commissioner to correct it.");
      delete mt.conc[hole]; delete mt.conc[String(hole)];
      if (!Object.keys(mt.conc).length) delete mt.conc;
      audit("concede-hole", hole, side, null);
    } else {
      if (cur === side) return { ok: true };                                   // a replay is a no-op
      if (r.final && !c.isAdmin) return no("match-final", "The match is already decided.");
      lockForPlay(state, mt, c.snapOf, c.now);
      mt.conc = { ...(mt.conc || {}), [hole]: side };
      audit("concede-hole", hole, cur || null, side);
    }
  } else {
    const cur = mt.concede;
    if (undo) {
      if (!cur || cur.side !== side) return { ok: true };
      const own = !!c.actorId && cur.by === c.actorId && c.now <= Number(cur.undoUntil || 0);
      if (!c.isAdmin && !own) return no("undo-expired", "Only the commissioner can withdraw this concession now.");
      delete mt.concede;
      audit("concede-match", -1, side, null);
    } else {
      if (cur && cur.side === side) return { ok: true };
      if (r.final && !c.isAdmin) return no("match-final", "The match is already decided.");
      if (r.final && !cur) return no("match-final", "The match is already decided on the course.");
      lockForPlay(state, mt, c.snapOf, c.now);
      mt.concede = { side, by: mine ? c.actorId : "commissioner", at: c.now, undoUntil: c.now + CONCEDE_UNDO_MS };
      audit("concede-match", -1, cur ? cur.side : null, side);
    }
  }
  mt.rev = (mt.rev || 0) + 1; // the History export revision follows the result
  return { ok: true };
}

/** The decision for matches stopped by this finalize, or null when no started match is unfinished. */
export function cupStopPolicy(state: any, raw: unknown): "halve" | "asis" | null {
  const byId = rosterIndex(state);
  const probe = { ...state, finalizedAt: null };
  const stopped = (state.matches || []).some((mt: any) => { const r = matchResultFor(probe, mt, byId); return r.holesPlayed > 0 && !r.final; });
  if (!stopped) return null;
  return raw === "asis" ? "asis" : raw === "halve" ? "halve" : null; // an older client sends nothing: the legacy outcome
}
