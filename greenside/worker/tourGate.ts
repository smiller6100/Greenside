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

// Integrity 3 — a child's PERMISSIVE projection is a LEASE. The child may rely on what the parent last told it
// for at most TOUR_LEASE_MS (measured from when the parent issued it); after that, the next score is decided only
// after the child re-verifies with the parent, synchronously, inside its write lock (`refresh`). A parent change
// that never reached the child (lost push, lost ack, interrupted fan-out) therefore governs that child no later
// than lease-expiry after the parent durably recorded it — and immediately once acknowledged. Restrictive answers
// never need verification (failing closed is always safe), and a child whose parent cannot be reached refuses
// transiently (the device keeps the score queued). Production lease: 20 s. TOUR_LEASE_MS (TEST_MODE only) may
// SHORTEN it, never lengthen it.
export const TOUR_LEASE_MS = 20000;
export function tourLeaseMs(env: any): number {
  const v = Number(env?.TOUR_LEASE_MS);
  return env?.TEST_MODE === "1" && Number.isFinite(v) && v > 0 && v < TOUR_LEASE_MS ? v : TOUR_LEASE_MS;
}
export interface GateOpts {
  // Re-verify with the parent (child rounds only). Applies any newer parent projection and returns the child's
  // current projection with a renewed lease, or null when the parent could not be reached. Only passed by callers
  // that hold the write lock (the authoritative check); fast pre-checks evaluate the stored projection as is.
  refresh?: () => Promise<any | null>;
  leaseMs?: number;
}

function childVerdict(c: any, pid: string, hole: number): GateResult | null {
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

export async function tourGateDetail(storage: DurableObjectStorage, pid: string, hole: number, opts: GateOpts = {}): Promise<GateResult | null> {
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
  let c: any = await storage.get("tourChild");
  // A child's stored projection may be stale, so a fast pre-check (no refresh, outside the lock) never refuses on
  // it: the authoritative locked check decides, after verifying a stale lease or any refusal with the parent.
  if (!opts.refresh) return null;
  {
    const lease = opts.leaseMs ?? TOUR_LEASE_MS;
    const fresh = !!c && Date.now() - (Number(c.leaseAt) || 0) <= lease;
    const stored = c ? childVerdict(c, pid, hole) : null;
    // P0-TOUR — a projection whose mirrored state lags it (an apply interrupted between two writes by an earlier
    // version of the apply) is healed by the refresh before anything is written on top of that state.
    let lagging = false;
    if (c && c.p) { const st: any = await storage.get("state"); lagging = !(Number(st?.tourProjSeq) >= Number(c.seq)); }
    // A TERMINAL refusal makes the device drop the score for good, so it is only ever issued after verifying with
    // the parent (a reinstatement that was not yet delivered must not cost the golfer a score). Refusals are rare,
    // so this costs at most one parent read per refused op.
    if (!fresh || lagging || (stored && !stored.transient)) {
      const nc = await opts.refresh();
      if (nc) {
        c = nc;
        // P0-TOUR — a verification answer is only as good as WHEN it was asked. The refreshed lease starts at the
        // earlier of the request-issue time and the parent's own issue time (never at arrival), so an answer that
        // arrives after that lease would already have expired cannot grant permission. A restrictive verdict from
        // it still refuses (failing closed is always safe) but only transiently, since it may already be out of
        // date; a permissive one never grants: the score waits on the device and is retried.
        const late = Date.now() - (Number(nc.leaseAt) || 0) > lease;
        const v = childVerdict(nc, pid, hole);
        if (late) return v ? { ...v, transient: true } : { error: "gate-unverified", transient: true };
        return v;
      }
      else if (!c) return { error: "not-ready", transient: true };
      // Parent unreachable with a stale lease: restrictive-wins. A stored refusal stands (as transient: it may be
      // lifted by a projection we could not fetch); a stored permission does NOT — the score waits on the device.
      else return stored ? { ...stored, transient: true } : { error: "gate-unverified", transient: true };
    }
  }
  if (!c) return { error: "not-ready", transient: true };
  return childVerdict(c, pid, hole);
}

// Back-compatible string form.
export async function tourScoreGate(storage: DurableObjectStorage, pid: string, hole: number): Promise<string | null> {
  const g = await tourGateDetail(storage, pid, hole);
  return g ? g.error : null;
}
