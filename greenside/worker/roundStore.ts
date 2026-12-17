// STORE — bounded-write storage layer for the GolfRound Durable Object (plain storage keys in the existing object:
// no new classes, no migrations, no new services).
//
// WHY: before this layer every scoring op rewrote the whole round `state` (~85 KB at 144 golfers) AND the whole
// applied-op ledger `appliedOps` (~136 KB, up to 1,000 entries) in one put, so a whole-field burst was limited by
// serializing and writing ~220 KB per op. This layer keeps the public storage API GolfRound (and tournament.ts,
// tourGate.ts, ...) already uses — `ctx.storage.get/put/delete/list` — and changes only how two keys are laid out:
//
// 1. `state` — CHECKPOINT + APPEND-ONLY JOURNAL.
//      state            the last checkpoint (exactly the old layout: an old build reads it as before)
//      sjc              the journal sequence the checkpoint includes (absent in old rounds = 0)
//      sj:<slot>        a RING of JOURNAL_MAX slots (slot = seq % JOURNAL_MAX); each record {s: seq, o: changes} holds the
//                       exact changes from the previous state ([op, path, value?], op s=set, d=delete, m=move-to-end+set),
//                       ~100-300 bytes per score. Reusing slots means no journal key is ever deleted (deletes are
//                       billed as rows written): a slot is only reused once its record is covered by a checkpoint,
//                       because at most JOURNAL_MAX records are ever outstanding.
//    put("state", v) diffs v against the authoritative in-memory copy and appends ONE journal record IN THE SAME
//    put call as every other key of that write (atomic: score, revision shard and ledger record commit together).
//    A diff that is large, or a journal that has grown past JOURNAL_MAX records / JOURNAL_BYTES, writes a full
//    checkpoint instead: put({state, sjc}) (one atomic put). Crash-safe at every step: a record with seq <= sjc is
//    ignored on load, so stale slots are harmless and nothing is applied twice or lost. A non-empty journal is also checkpointed by the
//    object's ALARM at most IDLE_CHECKPOINT_MS after its first record (the alarm is shared with GolfRound's position
//    sweep, earlier wake-up wins; unlike a setTimeout it does not keep the object from hibernating, so it adds no
//    billed duration), so a round at rest is back in the plain old layout within that window.
//    get("state") returns a private copy (structured clone) of the materialized state, exactly like the runtime's
//    own get() returns a fresh deserialized copy, so callers may keep mutating what they read.
//
// 2. `appliedOps` (the op-dedup ledger) — ONE KEY PER OP: `ao:<opId>`, bounded to the most recent `ledgerCap()`
//    entries (1,000 by default, as before). A lookup is one small read; a write adds one small key and evicts the
//    oldest key(s). The old monolithic `appliedOps` map is migrated lazily (copied in chunks, deleted last; a crash
//    mid-migration just repeats the idempotent copy). Until then, lookups fall back to it.
//
// Permanent stale-operation protection does not depend on either key: the per-cell revisions (`cmv:<n>` shards,
// owned by GolfRound) are never evicted. This layer does not touch them.
//
// The layer also counts every underlying storage call (calls, keys, and - when STORE_STATS=1 - approximate bytes as
// JSON length) for the benchmark, and has TEST_MODE crash points. Kill switch: env STORE_JOURNAL="off" makes every
// state write a full checkpoint (the old write pattern), which also folds any existing journal back into `state`.

type Op = ["s", string[], any] | ["d", string[]] | ["m", string[], any];

export const JOURNAL_MAX = 128;            // records before a forced checkpoint
export const JOURNAL_BYTES = 96 * 1024;    // journal bytes before a forced checkpoint
export const ENTRY_MAX_BYTES = 24 * 1024;  // a single change bigger than this is written as a checkpoint
export const IDLE_CHECKPOINT_MS = 30000;   // alarm-driven checkpoint of a non-empty journal, at most this long after its first record
const MIGRATE_CHUNK = 100;                 // keys per put while migrating the old ledger (API limit is 128)
const JKEY = (seq: number) => "sj:" + String(seq % JOURNAL_MAX).padStart(3, "0");

const isPlain = (x: any): x is Record<string, any> => x !== null && typeof x === "object" && !Array.isArray(x) && (Object.getPrototypeOf(x) === Object.prototype || Object.getPrototypeOf(x) === null);
const hasOwn = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

function leafEqual(a: any, b: any): boolean {
  if (a === b) return true;
  if (typeof a === "number" && typeof b === "number") return Number.isNaN(a) && Number.isNaN(b);
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) { if ((i in a) !== (i in b) || !leafEqual(a[i], b[i])) return false; }
    return true;
  }
  if (isPlain(a) && isPlain(b)) {
    const ka = Object.keys(a), kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i] || !leafEqual(a[ka[i]], b[kb[i]])) return false;
    return true;
  }
  return false;   // Date, Map, typed arrays...: never equal across copies, so they are replaced whole (correct, rare)
}

// Deep copy of plain data (objects, arrays, primitives) preserving key order and `undefined` values; anything else
// falls back to structuredClone. About twice as fast as structuredClone for a round state.
export function deepCopy<T>(v: T): T {
  if (v === null || typeof v !== "object") return v;
  if (Array.isArray(v)) { const n = v.length, o: any[] = new Array(n); for (let i = 0; i < n; i++) if (i in v) o[i] = deepCopy(v[i]); return o as any; }
  if (!isPlain(v)) return structuredClone(v);
  const o: any = Object.getPrototypeOf(v) === null ? Object.create(null) : {};
  for (const k in v as any) o[k] = deepCopy((v as any)[k]);
  return o;
}

// FAITHFUL diff: applying the result to `a` yields a value equal to `b` INCLUDING own-key order (the revision mirror
// `cellMeta` is evicted by insertion order) and keys whose value is `undefined`. Arrays and non-plain objects are
// replaced whole when they differ.
export function diffFaithful(a: any, b: any): Op[] {
  const out: Op[] = [];
  const path: string[] = [];
  const walk = (x: Record<string, any>, y: Record<string, any>) => {
    const kx = Object.keys(x), ky = Object.keys(y);
    // Fast path (the common case): same keys in the same order — compare values only.
    if (kx.length === ky.length) {
      let i = 0; while (i < kx.length && kx[i] === ky[i]) i++;
      if (i === kx.length) {
        for (const k of kx) {
          const xv = x[k], yv = y[k];
          if (xv === yv) continue;
          if (isPlain(xv) && isPlain(yv)) { path.push(k); walk(xv, yv); path.pop(); continue; }
          if (!leafEqual(xv, yv)) out.push(["s", [...path, k], yv]);
        }
        return;
      }
    }
    let structural = false;
    for (const k of kx) if (!hasOwn(y, k)) { out.push(["d", [...path, k]]); structural = true; }
    for (const k of ky) {
      const yv = y[k];
      if (!hasOwn(x, k)) { out.push(["s", [...path, k], yv]); structural = true; continue; }
      const xv = x[k];
      if (xv === yv) continue;
      if (isPlain(xv) && isPlain(yv)) { path.push(k); walk(xv, yv); path.pop(); continue; }
      if (!leafEqual(xv, yv)) out.push(["s", [...path, k], yv]);
    }
    // Key order: after in-place sets, deletes and appends, does the object list its keys in y's order?
    let expect: string[];
    if (!structural) expect = kx;
    else { const sim: Record<string, 1> = {}; for (const k of kx) if (hasOwn(y, k)) sim[k] = 1; for (const k of ky) sim[k] = 1; expect = Object.keys(sim); }
    let same = expect.length === ky.length;
    if (same) for (let i = 0; i < ky.length; i++) if (expect[i] !== ky[i]) { same = false; break; }
    if (same) return;
    // Keys re-inserted at the end (delete + set, e.g. a just-written revision mirror entry): emit "m" for them.
    const moved: string[] = []; const mset = new Set<string>();
    let i = 0, j = 0;
    while (i < expect.length && j < ky.length) {
      if (mset.has(ky[j])) { j++; continue; }
      if (expect[i] === ky[j]) { i++; j++; continue; }
      moved.push(expect[i]); mset.add(expect[i]); i++;
    }
    while (i < expect.length) { if (!mset.has(expect[i])) { moved.push(expect[i]); mset.add(expect[i]); } i++; }
    if (moved.length <= 16) {
      const tail = ky.filter((k) => mset.has(k));
      const sim: Record<string, 1> = {}; for (const k of expect) if (!mset.has(k)) sim[k] = 1; for (const k of tail) sim[k] = 1;
      const got = Object.keys(sim);
      if (got.length === ky.length && got.every((k, n) => k === ky[n])) { for (const k of tail) out.push(["m", [...path, k], y[k]]); return; }
    }
    out.push(["s", path.slice(), y]);    // fall back: replace this object whole (earlier nested ops are harmless)
  };
  if (isPlain(a) && isPlain(b)) walk(a, b);
  else if (!leafEqual(a, b)) out.push(["s", [], b]);
  return out;
}

// Apply ops WITHOUT mutating `base`: each object on a changed path is copied once (copy-on-write), so a reference
// handed out earlier (peekState) stays a stable snapshot.
export function applyOps(base: any, ops: Op[]): any {
  if (!ops.length) return base;
  const copied = new Set<any>();
  const own = (o: any) => { if (copied.has(o)) return o; const c = Array.isArray(o) ? o.slice() : { ...o }; copied.add(c); return c; };
  let root: any = isPlain(base) ? own(base) : {};
  for (const op of ops) {
    const p = op[1];
    if (p.length === 0) { root = op[0] === "d" ? undefined : op[2]; if (isPlain(root)) { root = { ...root }; copied.add(root); } continue; }
    let cur = root;
    for (let i = 0; i < p.length - 1; i++) {
      const k = p[i]; const child = cur[k];
      const nx = isPlain(child) ? own(child) : (() => { const o = {}; copied.add(o); return o; })();
      cur[k] = nx; cur = nx;
    }
    const last = p[p.length - 1];
    if (op[0] === "d") delete cur[last];
    else if (op[0] === "m") { delete cur[last]; cur[last] = op[2]; }
    else cur[last] = op[2];
  }
  return root;
}

const jsonLen = (v: any) => { try { const s = JSON.stringify(v); return s === undefined ? 0 : s.length; } catch { return 0; } };

export type StoreStats = {
  getCalls: number; getKeys: number; putCalls: number; putKeys: number; deleteCalls: number; deleteKeys: number;
  listCalls: number; listRows: number; bytesWritten: number; bytesRead: number;
  journalAppends: number; checkpoints: number; alarmSets: number; ledgerEvictions: number; ledgerMigrated: number;
  writtenByKind: Record<string, number>;
};
const freshStats = (): StoreStats => ({ getCalls: 0, getKeys: 0, putCalls: 0, putKeys: 0, deleteCalls: 0, deleteKeys: 0, listCalls: 0, listRows: 0, bytesWritten: 0, bytesRead: 0, journalAppends: 0, checkpoints: 0, alarmSets: 0, ledgerEvictions: 0, ledgerMigrated: 0, writtenByKind: {} });
const kindOf = (k: string) => { const i = k.indexOf(":"); return i > 0 ? k.slice(0, i + 1) : k; };

export type RoundStoreOpts = {
  ledgerCap?: () => number;      // dedup-ledger bound (GolfRound: 1000, or the D04 test seam)
  journal?: boolean;             // false = kill switch: every state write is a full checkpoint (old write pattern)
  passthrough?: boolean;         // true = no layout change at all (count only) — used for the "before" benchmark
  bytes?: boolean;               // count approximate bytes (JSON length) — costs CPU, benchmark only
  test?: boolean;                // TEST_MODE: enables the crash points and the raw test route
  alarms?: boolean;              // schedule the idle checkpoint on the object's alarm (default on)
};

export class RoundStore {
  raw: any;
  opts: RoundStoreOpts;
  stats: StoreStats = freshStats();
  // materialized state
  private loaded = false;
  private loading: Promise<void> | null = null;
  private cache: any = undefined;           // authoritative state as of the last write (copy-on-write; never handed out for mutation)
  private seq = 0;                          // last journal sequence written (or covered by the checkpoint)
  private ckSeq = 0;                        // sequence the stored checkpoint covers
  private jCount = 0; private jBytes = 0;   // journal records / bytes after the checkpoint
  private alarmAt: number | null = null;    // idle-checkpoint alarm this instance scheduled (or found earlier)
  // ledger
  private ledgerOrder: Map<string, number> | null = null;   // opId -> ts, insertion (= age) order; null until loaded
  private ledgerLoading: Promise<void> | null = null;
  private legacyLedger: Record<string, any> | null | undefined = undefined;  // undefined = not read yet; null = none
  // TEST_MODE crash injection: after `crashAfter` more underlying writes, every later write throws (process death)
  crashAfter = -1; crashed = false;
  facade: any;

  constructor(raw: any, opts: RoundStoreOpts = {}) {
    this.raw = raw; this.opts = opts;
    const self = this;
    const over: Record<string, any> = {
      get: (k: any, o?: any) => self.get(k, o),
      put: (k: any, v?: any, o?: any) => self.put(k, v, o),
      delete: (k: any, o?: any) => self.del(k, o),
      list: (o?: any) => self.list(o),
    };
    // An empty proxy target: the trap forwards to the real object, and no proxy invariant can bind to the real
    // object's own (possibly non-configurable) properties.
    this.facade = new Proxy({}, {
      get(_t, prop) {
        if (typeof prop === "string" && hasOwn(over, prop)) return over[prop];
        const v = raw[prop];
        return typeof v === "function" ? v.bind(raw) : v;
      },
      has(_t, prop) { return prop in raw; },
    });
  }

  // A DurableObjectState whose `.storage` is this layer; everything else is the real object.
  wrapCtx<T extends object>(ctx: T): T {
    const facade = this.facade;
    const real: any = ctx;
    return new Proxy({} as any, {
      get(_t, prop) { if (prop === "storage") return facade; const v = real[prop]; return typeof v === "function" ? v.bind(real) : v; },
      has(_t, prop) { return prop in real; },
    });
  }

  // ---- counting wrappers over the real storage --------------------------------------------------------------
  private rGet(k: any, o?: any): Promise<any> {
    this.stats.getCalls++; this.stats.getKeys += Array.isArray(k) ? k.length : 1;
    const p = this.raw.get(k, o);
    if (!this.opts.bytes) return p;
    return p.then((v: any) => { this.stats.bytesRead += v instanceof Map ? [...v.values()].reduce((a, x) => a + jsonLen(x), 0) : jsonLen(v); return v; });
  }
  private writeGuard() {
    if (this.crashed) throw new Error("store: injected crash (writes stopped)");
    if (this.crashAfter === 0) { this.crashed = true; throw new Error("store: injected crash (writes stopped)"); }
    if (this.crashAfter > 0) this.crashAfter--;
  }
  private rPut(entries: Record<string, any>, o?: any): Promise<any> {
    this.writeGuard();
    const keys = Object.keys(entries);
    this.stats.putCalls++; this.stats.putKeys += keys.length;
    if (this.opts.bytes) for (const k of keys) { const n = jsonLen(entries[k]) + k.length; this.stats.bytesWritten += n; const kd = kindOf(k); this.stats.writtenByKind[kd] = (this.stats.writtenByKind[kd] || 0) + n; }
    // One key: the two-argument form (as the code before this layer used), so minimal storages work too.
    return keys.length === 1 ? this.raw.put(keys[0], entries[keys[0]], o) : this.raw.put(entries, o);
  }
  private rDel(keys: string[], o?: any): Promise<any> {
    if (!keys.length) return Promise.resolve(0);
    this.writeGuard();
    this.stats.deleteCalls++; this.stats.deleteKeys += keys.length;
    return keys.length === 1 ? this.raw.delete(keys[0], o).then((x: any) => (x ? 1 : 0)) : this.raw.delete(keys, o);
  }
  private async rList(o?: any): Promise<Map<string, any>> {
    this.stats.listCalls++;
    const m: Map<string, any> = await this.raw.list(o);
    this.stats.listRows += m.size;
    if (this.opts.bytes) for (const v of m.values()) this.stats.bytesRead += jsonLen(v);
    return m;
  }

  // ---- load -------------------------------------------------------------------------------------------------
  init(): Promise<void> {
    if (this.loaded) return Promise.resolve();
    if (!this.loading) this.loading = this.load().catch((e) => { this.loading = null; throw e; });
    return this.loading;
  }
  private async load() {
    if (this.opts.passthrough) { this.loaded = true; return; }
    const [st0, ck0] = await Promise.all([this.rGet("state"), this.rGet("sjc")]);   // single-key form: works on any storage
    let st = st0;
    const ck = Number(ck0) || 0;
    let seq = ck, count = 0, bytes = 0;
    const j = await this.rList({ prefix: "sj:" });
    const recs = [...j.values()].filter((r) => r && Number(r.s) > ck && Array.isArray(r.o)).sort((a, b) => a.s - b.s);
    for (const rec of recs) {                         // records at or below the checkpoint are stale slots: ignored
      if (rec.s !== seq + 1) break;                   // contiguous only (a gap cannot occur; never apply past one)
      st = applyOps(st, rec.o); seq = rec.s; count++; bytes += Number(rec.n) || 0;
    }
    this.cache = st; this.seq = seq; this.ckSeq = ck; this.jCount = count; this.jBytes = bytes; this.loaded = true;
    if (count && (this.opts.journal === false)) this.checkpoint();     // kill switch: fold the journal back in
    else if (count) this.armIdle();
  }

  // The authoritative state, read-only. Callers MUST NOT mutate it (use get("state") for a private copy).
  async peekState(): Promise<any> { if (this.opts.passthrough) return this.rGet("state"); await this.init(); return this.cache; }

  // ---- facade: get ------------------------------------------------------------------------------------------
  async get(k: any, o?: any): Promise<any> {
    if (this.opts.passthrough) return this.rGet(k, o);
    await this.init();
    if (Array.isArray(k)) {
      const special = k.filter((x: string) => x === "state" || x === "sjc" || String(x).startsWith("ao:"));
      const rest = k.filter((x: string) => !special.includes(x));
      const out: Map<string, any> = rest.length ? await this.rGet(rest, o) : new Map();
      for (const x of special) { const v = await this.get(x, o); if (v !== undefined) out.set(x, v); }
      return out;
    }
    if (k === "state") return this.cache === undefined ? undefined : deepCopy(this.cache);
    if (k === "sjc") return this.ckSeq || undefined;
    if (typeof k === "string" && k.startsWith("ao:")) {
      const v = await this.rGet(k, o);
      if (v !== undefined) return v;
      const leg = await this.legacy();
      return leg ? leg[k.slice(3)] : undefined;
    }
    return this.rGet(k, o);
  }

  // ---- facade: put ------------------------------------------------------------------------------------------
  put(k: any, v?: any, o?: any): Promise<any> {
    let entries: Record<string, any>, opts: any;
    if (typeof k === "string") { entries = { [k]: v }; opts = o; } else { entries = k; opts = v; }
    if (this.opts.passthrough) return this.rPut(entries, opts);
    if (!this.loaded) return this.init().then(() => this.putNow(entries, opts));
    return this.putNow(entries, opts);
  }
  private putNow(entries: Record<string, any>, opts?: any): Promise<any> {
    const writes: Record<string, any> = { ...entries };
    delete writes.sjc;                                  // internal key: never written by callers
    if (hasOwn(writes, "state")) {
      const next = writes.state; delete writes.state;
      this.stageState(next, writes);                  // adds `sj:<slot>`, or `state` + `sjc` (checkpoint)
    }
    const ledgerKeys = Object.keys(writes).filter((x) => x.startsWith("ao:"));
    const p = Object.keys(writes).length ? this.safePut(writes, opts) : Promise.resolve();
    const tail: Promise<any>[] = [p];
    if (ledgerKeys.length) tail.push(this.noteLedger(ledgerKeys, writes));
    return Promise.all(tail).then(() => undefined);
  }
  // Decide journal vs checkpoint for a new state value; adds the right keys to `writes` (same put = atomic).
  private stageState(next: any, writes: Record<string, any>): void {
    const journal = this.opts.journal !== false && this.cache !== undefined && next !== undefined;
    if (journal) {
      const ops = diffFaithful(this.cache, next);
      if (!ops.length) return null;                     // nothing changed: nothing to write
      const copy: Op[] = deepCopy(ops);                 // never alias the caller's objects
      const n = jsonLen(copy);
      if (n <= ENTRY_MAX_BYTES && this.jCount < JOURNAL_MAX && this.jBytes + n <= JOURNAL_BYTES) {
        const s = ++this.seq;
        writes[JKEY(s)] = { s, o: copy, n, at: Date.now() };
        this.cache = applyOps(this.cache, copy);
        this.jCount++; this.jBytes += n; this.stats.journalAppends++;
        this.armIdle();
        return;
      }
    }
    // Checkpoint: the full state plus the sequence it covers, in the same put; then drop covered journal keys.
    const s = ++this.seq;
    writes.state = next; writes.sjc = s;
    this.cache = next === undefined ? undefined : deepCopy(next);
    this.afterCheckpoint(s);
  }
  // A failed underlying write: the in-memory copy may be ahead of storage. Drop it; the next access reloads from
  // storage. (In workerd a failed write also breaks the object's output gate, so nothing after it is acknowledged.)
  // rPut, with a synchronous throw (crash point, unserializable value) turned into a rejection; any failure drops
  // the in-memory copy.
  private safePut(entries: Record<string, any>, opts?: any): Promise<any> {
    let p: Promise<any>;
    try { p = this.rPut(entries, opts); } catch (e) { p = Promise.reject(e); }
    return p.catch((e) => { this.invalidate(); throw e; });
  }
  private invalidate() { this.loaded = false; this.loading = null; this.cache = undefined; }
  // Nothing to delete after a checkpoint: the covered ring slots are simply reused by later records.
  private afterCheckpoint(s: number): null {
    this.ckSeq = s; this.jCount = 0; this.jBytes = 0; this.stats.checkpoints++;
    return null;
  }
  private async delChunks(keys: string[]) { for (let i = 0; i < keys.length; i += 128) await this.rDel(keys.slice(i, i + 128)); }

  // Write the current materialized state as a checkpoint (idle timer, kill switch, tests).
  checkpoint(): Promise<any> {
    if (this.opts.passthrough || !this.loaded || this.cache === undefined || !this.jCount) return Promise.resolve();
    const s = ++this.seq;
    const p = this.safePut({ state: this.cache, sjc: s });
    this.afterCheckpoint(s);
    return p;
  }
  // Make sure the object's alarm fires within IDLE_CHECKPOINT_MS (never postpones an earlier alarm). One getAlarm +
  // at most one setAlarm per quiet period; not on the write's critical path.
  private armIdle() {
    if (this.opts.alarms === false || typeof this.raw.setAlarm !== "function") return;
    const now = Date.now();
    if (this.alarmAt != null && this.alarmAt > now - 5000) return;    // already armed for this period
    const target = now + IDLE_CHECKPOINT_MS; this.alarmAt = target;
    (async () => {
      const cur = await this.raw.getAlarm();
      if (cur == null || cur > target) { this.writeGuard(); await this.raw.setAlarm(target); this.stats.alarmSets++; } else this.alarmAt = cur;
    })().catch(() => { this.alarmAt = null; });
  }
  // Called first thing from the object's alarm() handler: fold a non-empty journal into `state`.
  async onAlarm(): Promise<void> { this.alarmAt = null; await this.init(); await this.checkpoint(); }

  // ---- facade: delete / list --------------------------------------------------------------------------------
  async del(k: any, o?: any): Promise<any> {
    if (this.opts.passthrough) { const keys = Array.isArray(k) ? k : [k]; const r = await this.rDel(keys, o); return Array.isArray(k) ? r : !!r; }
    await this.init();
    const keys: string[] = Array.isArray(k) ? [...k] : [k];
    if (keys.includes("state")) {
      const j = await this.rList({ prefix: "sj:" });
      keys.push("sjc", ...j.keys());
      this.cache = undefined; this.jCount = 0; this.jBytes = 0; this.ckSeq = this.seq;
    }
    for (const x of keys) if (x.startsWith("ao:")) { this.ledgerOrder?.delete(x.slice(3)); if (this.legacyLedger) delete this.legacyLedger[x.slice(3)]; }
    if (keys.includes("appliedOps")) this.legacyLedger = null;
    const r = await this.rDel([...new Set(keys)], o);
    return Array.isArray(k) ? r : !!r;
  }
  list(o?: any): Promise<Map<string, any>> { return this.rList(o); }

  // ---- ledger -----------------------------------------------------------------------------------------------
  private async legacy(): Promise<Record<string, any> | null> {
    if (this.legacyLedger === undefined) this.legacyLedger = (await this.rGet("appliedOps")) || null;
    return this.legacyLedger;
  }
  // Load the age order of the per-op ledger and migrate an old monolithic `appliedOps` map (lazy, once).
  private loadLedger(): Promise<void> {
    if (this.ledgerOrder) return Promise.resolve();
    if (!this.ledgerLoading) this.ledgerLoading = (async () => {
      const m = await this.rList({ prefix: "ao:" });
      const rows: [string, number][] = [];
      for (const [k, v] of m) rows.push([k.slice(3), Number(v?.ts) || 0]);
      const leg = await this.legacy();
      if (leg) {
        const have = new Set(rows.map((r) => r[0]));
        const todo = Object.entries(leg).filter(([id]) => !have.has(id));
        for (let i = 0; i < todo.length; i += MIGRATE_CHUNK) {
          const chunk: Record<string, any> = {};
          for (const [id, rec] of todo.slice(i, i + MIGRATE_CHUNK)) chunk["ao:" + id] = rec;
          await this.rPut(chunk);                          // idempotent copy; a crash here repeats it next time
          this.stats.ledgerMigrated += Object.keys(chunk).length;
        }
        for (const [id, rec] of todo) rows.push([id, Number(rec?.ts) || 0]);
        await this.rDel(["appliedOps"]);                   // last: only once every entry has its own key
        this.legacyLedger = null;
      }
      rows.sort((a, b) => a[1] - b[1]);
      // Entries written in this instance before the order was loaded are already in rows (they were listed).
      this.ledgerOrder = new Map(rows);
    })().catch((e) => { this.ledgerLoading = null; throw e; });
    return this.ledgerLoading;
  }
  private async noteLedger(keys: string[], writes: Record<string, any>) {
    await this.loadLedger();
    const order = this.ledgerOrder!;
    for (const k of keys) { const id = k.slice(3); order.delete(id); order.set(id, Number(writes[k]?.ts) || Date.now()); }
    const cap = Math.max(1, (this.opts.ledgerCap ? this.opts.ledgerCap() : 1000) || 1000);
    if (order.size <= cap) return;
    const evict: string[] = [];
    for (const id of order.keys()) { if (order.size - evict.length <= cap) break; evict.push(id); }
    for (const id of evict) order.delete(id);
    this.stats.ledgerEvictions += evict.length;
    await this.delChunks(evict.map((id) => "ao:" + id));
  }

  // ---- diagnostics / tests ----------------------------------------------------------------------------------
  info() { return { loaded: this.loaded, seq: this.seq, checkpointSeq: this.ckSeq, journalRecords: this.jCount, journalBytes: this.jBytes, ledgerSize: this.ledgerOrder ? this.ledgerOrder.size : null, legacyLedger: this.legacyLedger === undefined ? "unread" : !!this.legacyLedger }; }
  resetStats() { this.stats = freshStats(); }
  // TEST_MODE route (GolfRound forwards `/__store` here). Raw reads/writes bypass this layer (to seed an old-format
  // round or inspect the physical layout); crash points stop all later writes, as a process death would.
  async testRoute(body: any): Promise<Response> {
    const out: any = { ok: true };
    if (body.seedRaw) { const e = body.seedRaw; for (const [k, v] of Object.entries(e)) { if (v === null) await this.raw.delete(k); else await this.raw.put(k, v); } }
    if (body.crashAfter != null) { this.crashAfter = Number(body.crashAfter); this.crashed = false; }
    if (body.checkpoint) await this.checkpoint();
    if (body.dumpRaw) { const m: Map<string, any> = await this.raw.list(body.prefix ? { prefix: String(body.prefix) } : undefined); out.raw = Object.fromEntries(m); }
    if (body.rawKeys) { const m: Map<string, any> = await this.raw.list(); out.keys = [...m.keys()]; out.sizes = Object.fromEntries([...m].map(([k, v]) => [k, jsonLen(v)])); }
    if (body.stats) out.stats = this.stats;
    if (body.info) out.info = this.info();
    if (body.resetStats) this.resetStats();
    return Response.json(out);
  }
}
