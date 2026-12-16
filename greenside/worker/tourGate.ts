/// <reference types="@cloudflare/workers-types" />
// Tournaments — the authoritative scoring gate, called from GolfRound's score write paths. Dependency-free on
// purpose (GolfRound imports it statically; the full tournament engine is loaded only for /tour/* requests).
//
// SERIALIZATION: GolfRound calls this INSIDE its single-object write lock (withWriteLock), after re-reading the
// state it is about to write, and every tournament lifecycle/entry mutation (worker/tournament.ts) runs under the
// SAME lock. So the gate check and the score write form one critical section relative to suspend / finalize /
// cancel / WD / DQ / correction: a score is either written before the lifecycle change (and so is part of what
// that change reads, e.g. the finalized board) or it is refused. Durable Object co-location alone would not give
// this (any non-storage await opens the input gate); the shared lock does.
//
// Which record governs this object:
//   "tour"      the PARENT tournament record. This object also hosts ROUND 1 (a single-round event is a parent
//               with one child round living in the same object — the T0/T1 layout, unchanged).
//   "tourChild" the projection a parent pushed into a LATER round's own GolfRound (round 2..N).
// A tournament round with neither record fails CLOSED ("not-ready", e.g. a child created but not yet projected).
//
// Returns null when the op may proceed, or a refusal. `transient` refusals (suspended, not yet checked in) tell the
// device to keep the score queued and replay it later; terminal ones (final, cancelled, WD/DQ/NC, missed cut)
// are rejected for good.
const OPEN_PARENT = new Set(["in_progress", "resumed"]);
export interface GateResult { error: string; transient: boolean }

function roundStatusOfParent(t: any): string {
  const r = Array.isArray(t.rounds) && t.rounds.length ? t.rounds[0] : null;
  if (r && r.status) return String(r.status);
  // Legacy (pre-T2) record: the event status IS round 1's status.
  const s = String(t.status);
  return OPEN_PARENT.has(s) ? "live" : s === "suspended" ? "suspended" : s;
}

export async function tourGateDetail(storage: DurableObjectStorage, pid: string, hole: number): Promise<GateResult | null> {
  const t: any = await storage.get("tour");
  if (t) {
    const rs = roundStatusOfParent(t);
    if (rs !== "live") {
      const st = String(t.status);
      const err = !OPEN_PARENT.has(st) ? `tournament-${st}` : `round-${rs}`;
      return { error: err, transient: st === "suspended" || rs === "suspended" };
    }
    const e = t.entries?.[pid];
    if (!e || e.wait) return { error: "not-entered", transient: false };
    if (e.status !== "active") return { error: `entry-${e.status}`, transient: false };
    if (e.cut && e.cut.made === false) return { error: "missed-cut", transient: false };
    const r1 = Array.isArray(t.rounds) && t.rounds[0];
    const nums: number[] = (r1 && Array.isArray(r1.holes) && r1.holes.length ? r1.holes : null) || (t.frozen?.course || t.cfg?.course)?.holeNums || [];
    if (nums.length && !nums.includes(hole)) return { error: "bad-hole", transient: false };
    if (t.cfg?.checkin === "require" && !e.checkedIn) return { error: "not-checked-in", transient: true };
    return null;
  }
  const c: any = await storage.get("tourChild");
  if (!c) return { error: "not-ready", transient: true };
  const rs = String(c.status);
  if (rs !== "live") return { error: rs === "suspended" ? "tournament-suspended" : `round-${rs}`, transient: rs === "suspended" || rs === "scheduled" };
  const e = c.entries?.[pid];
  if (!e) return { error: "not-entered", transient: false };
  if (!e.ok) return { error: e.why ? String(e.why) : "not-eligible", transient: false };
  const nums: number[] = Array.isArray(c.holes) ? c.holes : [];
  if (nums.length && !nums.includes(hole)) return { error: "bad-hole", transient: false };
  if (c.checkin === "require" && !e.checkedIn) return { error: "not-checked-in", transient: true };
  return null;
}

// Back-compatible string form.
export async function tourScoreGate(storage: DurableObjectStorage, pid: string, hole: number): Promise<string | null> {
  const g = await tourGateDetail(storage, pid, hole);
  return g ? g.error : null;
}
