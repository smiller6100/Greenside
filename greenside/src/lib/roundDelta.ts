// WS-DELTA — versioned delta updates for the round socket (pure; shared by the worker and the client).
//
// Wire protocol (a client opts in with `?caps=delta` on the connect URL, or a `{type:"hello",caps:["delta"]}`
// message; a client that does neither is a LEGACY client and keeps receiving exactly the old full-state frames):
//   {type:"state", state, v, snap?:true}   full snapshot at version v (sent on connect, on request, and as fallback)
//   {type:"delta", from, v, ops}           changes from version `from` to version `v`
//   {type:"snapshot"}                       client -> server: "I lost my place, send a snapshot"
// `ops` is a list of [path] (delete) or [path, value] (set) entries; `path` is a list of object keys from the
// state root. Arrays are never patched element-wise: a changed array is replaced whole at its path.
// A client applies a delta only when `from` equals the version it holds; anything else is a gap, and it asks
// for a snapshot (deltas are ignored until one arrives). Every server frame carrying state has a version that
// increases monotonically for the life of the object instance (see worker/roundDelta.ts for the restart case).

export type DeltaOp = [string[]] | [string[], unknown];
export type DeltaMsg = { type: "delta"; from: number; v: number; ops: DeltaOp[] };
export type StateMsg = { type: "state"; state: any; v?: number; snap?: boolean };

const isObj = (x: unknown): x is Record<string, any> => x !== null && typeof x === "object" && !Array.isArray(x);
const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
// A key whose value is undefined is absent on the wire (JSON drops it), so treat it as absent here too.
const present = (o: Record<string, any>, k: string) => has(o, k) && o[k] !== undefined;

export function deepEqual(a: any, b: any): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") {
    // JSON equivalence for the odd cases: NaN/Infinity serialize as null.
    if (typeof a === "number" && typeof b === "number") return Number.isNaN(a) && Number.isNaN(b);
    return false;
  }
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
    return true;
  }
  for (const k in a) if (present(a, k) && !(present(b, k) && deepEqual(a[k], b[k]))) return false;
  for (const k in b) if (present(b, k) && !present(a, k)) return false;
  return true;
}

// Changes that turn `prev` into `next`. Plain objects are walked up to `maxDepth` levels (scores[pid][hole] is
// depth 3); below that, or for arrays/primitives, a changed value is replaced whole.
export function diffState(prev: any, next: any, maxDepth = 4): DeltaOp[] {
  const out: DeltaOp[] = [];
  const path: string[] = [];                          // shared stack; copied only when an op is emitted
  const walk = (a: any, b: any, depth: number) => {
    if (a === b) return;
    if (isObj(a) && isObj(b) && depth < maxDepth) {
      for (const k in a) if (has(a, k) && a[k] !== undefined && !(has(b, k) && b[k] !== undefined)) out.push([[...path, k]]);
      for (const k in b) {
        if (!has(b, k)) continue;
        const bv = b[k];
        if (bv === undefined) continue;
        const av = has(a, k) ? a[k] : undefined;
        if (av === undefined) { out.push([[...path, k], bv]); continue; }
        if (av === bv) continue;
        if (typeof bv !== "object" || bv === null) { if (!deepEqual(av, bv)) out.push([[...path, k], bv]); continue; }
        path.push(k); walk(av, bv, depth + 1); path.pop();
      }
      return;
    }
    if (!deepEqual(a, b)) out.push([path.slice(), b]);
  };
  walk(prev, next, 0);
  return out;
}

// Apply ops to `base` WITHOUT mutating it: every object on a changed path is copied once (so React sees new
// references exactly where something changed, and the caller's base snapshot stays intact).
export function applyDelta<T = any>(base: T, ops: DeltaOp[]): T {
  if (!ops.length) return base;
  const copied = new Set<any>();
  const own = (o: any) => { if (copied.has(o)) return o; const c = Array.isArray(o) ? o.slice() : { ...o }; copied.add(c); return c; };
  let root: any = isObj(base) ? own(base) : {};
  for (const op of ops) {
    const path = op[0];
    if (!Array.isArray(path)) continue;
    if (path.length === 0) { if (op.length === 2) root = own(isObj(op[1]) ? op[1] : {}); continue; }
    let cur = root;
    for (let i = 0; i < path.length - 1; i++) {
      const k = path[i];
      const child = cur[k];
      let next: any;
      if (isObj(child)) next = own(child); else { next = {}; copied.add(next); }
      cur[k] = next; cur = next;
    }
    const last = path[path.length - 1];
    if (op.length === 2) cur[last] = op[1]; else delete cur[last];
  }
  return root as T;
}

// Client-side version tracking for one socket. Feed it every `state` and `delta` frame; it returns the new
// authoritative base to use, or asks the caller to request a snapshot when it detects a gap.
export class DeltaTracker {
  v: number | null = null;
  awaiting = false;             // a snapshot is outstanding (requested, or the initial one is in flight)
  awaitingSince = 0;
  gaps = 0;                     // number of gaps detected (diagnostics/tests)
  private resendAfterMs: number;
  constructor(resendAfterMs = 3000) { this.resendAfterMs = resendAfterMs; }
  // A full state frame: always authoritative. Adopt its version (an old server sends none).
  onState(msg: StateMsg): any {
    this.v = typeof msg.v === "number" ? msg.v : null;
    this.awaiting = false; this.awaitingSince = 0;
    return msg.state;
  }
  // A delta frame against the current base. Returns {state} when applied, {resync:true} when the caller should
  // send {type:"snapshot"}, or {} when the frame is ignored (no base yet, or a snapshot is already on its way).
  onDelta(base: any, msg: DeltaMsg, now = Date.now()): { state?: any; resync?: boolean } {
    if (!msg || !Array.isArray(msg.ops) || typeof msg.v !== "number") return {};
    if (this.v === null || base == null) {
      // The connect snapshot is normally already in flight: wait for it, and ask only if it never shows up.
      if (!this.awaiting) { this.awaiting = true; this.awaitingSince = now; return {}; }
      return this.ask(now);
    }
    if (msg.v <= this.v) return {};                                  // already covered by a newer snapshot
    if (msg.from !== this.v) { if (!this.awaiting) this.gaps++; return this.ask(now); } // a gap: at least one version missed
    if (this.awaiting) return {};                                    // a snapshot is coming; don't build on a stale base
    this.v = msg.v;
    return { state: applyDelta(base, msg.ops) };
  }
  private ask(now: number): { resync?: boolean } {
    if (this.awaiting && now - this.awaitingSince < this.resendAfterMs) return {};
    this.awaiting = true; this.awaitingSince = now;
    return { resync: true };
  }
}
