// SPECT — versioned board updates for spectator sockets (pure; shared by the worker and the client).
//
// Wire protocol (subprotocol "gs2-spect.1"):
//   server -> client  {t:"snap", v, d}          the whole projection at version v (on connect, on request, after a wake)
//                     {t:"d", f, v, o}           changes from version f to version v (o = ops, see below)
//                     {t:"bye", why}             the server is closing this socket on purpose; why is one of
//                                                "revoked" (link turned off or replaced), "reauth" (ticket expired:
//                                                fetch the page again for a new one), "ended" (event gone), "off"
//                                                (display turned off), "busy" (too many sockets / messages)
//                     "pong"                     answer to "ping" (runtime auto-response; never wakes the object)
//   client -> server  "ping"                     liveness probe (auto-response)
//                     {t:"snap"}                 "I lost my place, send a snapshot" (rate limited)
// A delta is sent only when the projection actually changed, so an idle or finished board sends nothing.
//
// ops: [path] deletes, [path, value] sets. Unlike the round socket's diff (src/lib/roundDelta.ts) arrays of the same
// length are diffed element by element (path segments are indexes), because a leaderboard is an array of rows and
// one score usually changes a few rows, not all of them. Arrays whose length changed are replaced whole.
// Keyed rows: when a re-sort moves rows (a leaderboard after a score), an array whose elements all carry a unique
// string `pid` is sent as [path, {o: new key order, c: {key: row} for changed or new rows}, "k"] instead.

export type SOp = [string[]] | [string[], unknown] | [string[], { o: string[]; c: Record<string, unknown> }, "k"];
export type SpectSnap = { t: "snap"; v: number; d: any };
export type SpectDelta = { t: "d"; f: number; v: number; o: SOp[] };

const isObj = (x: unknown): x is Record<string, any> => x !== null && typeof x === "object" && !Array.isArray(x);
const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

// JSON equality (undefined-valued keys are absent, as on the wire).
export function jsonEqual(a: any, b: any): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") {
    if (typeof a === "number" && typeof b === "number") return Number.isNaN(a) && Number.isNaN(b);
    return false;
  }
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (!jsonEqual(a[i], b[i])) return false; return true; }
  for (const k in a) if (has(a, k) && a[k] !== undefined && !(has(b, k) && b[k] !== undefined && jsonEqual(a[k], b[k]))) return false;
  for (const k in b) if (has(b, k) && b[k] !== undefined && !(has(a, k) && a[k] !== undefined)) return false;
  return true;
}

export function diffJson(prev: any, next: any, maxDepth = 10): SOp[] {
  const out: SOp[] = [];
  const path: string[] = [];
  const walk = (a: any, b: any, depth: number) => {
    if (a === b) return;
    if (depth < maxDepth && isObj(a) && isObj(b)) {
      for (const k in a) if (has(a, k) && a[k] !== undefined && !(has(b, k) && b[k] !== undefined)) out.push([[...path, k]]);
      for (const k in b) {
        if (!has(b, k) || b[k] === undefined) continue;
        if (!(has(a, k) && a[k] !== undefined)) { out.push([[...path, k], b[k]]); continue; }
        path.push(k); walk(a[k], b[k], depth + 1); path.pop();
      }
      return;
    }
    if (depth < maxDepth && Array.isArray(a) && Array.isArray(b)) {
      const ka = keysOf(a), kb = ka && keysOf(b);
      if (ka && kb && (a.length !== b.length || ka.some((k, i) => k !== kb[i]))) {
        const prev = new Map<string, any>(); a.forEach((x: any) => prev.set(x.pid, x));
        const c: Record<string, unknown> = {};
        for (const x of b) { const p = prev.get(x.pid); if (p === undefined || !jsonEqual(p, x)) c[x.pid] = x; }
        const op: SOp = [path.slice(), { o: kb, c }, "k"];
        if (JSON.stringify(op).length < JSON.stringify(b).length) { out.push(op); return; }
        out.push([path.slice(), b]); return;
      }
    }
    if (depth < maxDepth && Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
      for (let i = 0; i < b.length; i++) { path.push(String(i)); walk(a[i], b[i] === undefined ? null : b[i], depth + 1); path.pop(); }
      return;
    }
    if (!jsonEqual(a, b)) out.push([path.slice(), b]);
  };
  walk(prev, next, 0);
  return out;
}

// The `pid` of every element when all are objects with a unique string pid (else null).
function keysOf(arr: any[]): string[] | null {
  if (!arr.length) return null;
  const out: string[] = []; const seen = new Set<string>();
  for (const x of arr) { if (!isObj(x) || typeof x.pid !== "string" || seen.has(x.pid)) return null; seen.add(x.pid); out.push(x.pid); }
  return out;
}

// Apply ops WITHOUT mutating `base`: every object/array on a changed path is copied once.
export function applyJson<T = any>(base: T, ops: SOp[]): T {
  if (!ops.length) return base;
  const copied = new Set<any>();
  const own = (o: any) => { if (copied.has(o)) return o; const c = Array.isArray(o) ? o.slice() : { ...o }; copied.add(c); return c; };
  let root: any = base !== null && typeof base === "object" ? own(base) : {};
  for (const op of ops) {
    const p = op[0];
    if (!Array.isArray(p)) continue;
    if (p.length === 0) { root = op.length === 2 ? op[1] : {}; continue; }
    let cur = root;
    for (let i = 0; i < p.length - 1; i++) {
      const c = cur[p[i]];
      const nx = c !== null && typeof c === "object" ? own(c) : (copied.add({}), {});
      cur[p[i]] = nx; cur = nx;
    }
    const last = p[p.length - 1];
    if (op.length === 3 && op[2] === "k") {
      const prev = new Map<string, any>(); if (Array.isArray(cur[last])) for (const x of cur[last]) if (x && typeof x === "object") prev.set(x.pid, x);
      const k = op[1] as { o: string[]; c: Record<string, unknown> };
      cur[last] = k.o.map((id) => (has(k.c, id) ? k.c[id] : prev.get(id)));
    } else if (op.length === 2) cur[last] = op[1]; else if (Array.isArray(cur)) cur.splice(Number(last), 1); else delete cur[last];
  }
  return root as T;
}

// A fast 53-bit content hash (cyrb53) of a JSON string: change detection across hibernation (not security).
export function hash53(s: string): string {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const ch = s.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

// Client-side version tracking: feed every frame; returns the new board, or asks for a snapshot on a gap.
export class SpectTracker {
  v: number | null = null;
  data: any = null;
  gaps = 0;
  private askedAt = 0;
  onFrame(m: any, now = Date.now()): { data?: any; resync?: boolean } {
    if (!m || typeof m !== "object") return {};
    if (m.t === "snap" && typeof m.v === "number") { this.v = m.v; this.data = m.d; this.askedAt = 0; return { data: m.d }; }
    if (m.t !== "d" || typeof m.v !== "number" || !Array.isArray(m.o)) return {};
    if (this.v === null) return this.ask(now);
    if (m.v <= this.v) return {};
    if (m.f !== this.v) { this.gaps++; return this.ask(now); }
    this.v = m.v; this.data = applyJson(this.data, m.o); return { data: this.data };
  }
  reset() { this.v = null; this.data = null; this.askedAt = 0; }
  private ask(now: number) { if (this.askedAt && now - this.askedAt < 3000) return {}; this.askedAt = now; return { resync: true }; }
}

// Reconnect delay: exponential with full jitter (base 1 s, cap 30 s; a refusal waits at least `floorMs`).
export function backoffMs(attempt: number, rnd = Math.random(), floorMs = 0, baseMs = 1000, capMs = 30000): number {
  const ceil = Math.min(capMs, baseMs * Math.pow(2, Math.max(0, attempt)));
  return Math.max(floorMs, Math.round(ceil / 2 + rnd * ceil / 2));
}
