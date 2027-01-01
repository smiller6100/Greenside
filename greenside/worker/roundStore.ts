// STORE / STORE2 — storage layer for the GolfRound Durable Object (plain storage keys in the existing object: no new
// classes, no migrations, no new services). GolfRound, tournament.ts, tourGate.ts ... keep calling
// `ctx.storage.get/put/delete/list`; `ctx` is wrapped so that `.storage` is this layer's facade.
//
// TWO MODES (STORE2). The mode is chosen by the env var STORE_JOURNAL, read when the object starts:
//
//   LEGACY (default; STORE_JOURNAL unset or anything but "on") — writes EXACTLY the pre-STORE layout:
//      state        the whole round state, rewritten on every write
//      appliedOps   the op-dedup ledger map, rewritten on every ledger write, pruned to the newest ledgerCap() by ts
//    GolfRound's per-op ledger calls (`get/put("ao:<opId>")`) are translated to that map here. On load, anything a
//    journal-mode build left behind (journal records, `ao:` keys, markers) is FOLDED back into that layout first,
//    so a pre-STORE build can take the object over at any time with nothing missing (see foldLegacy).
//
//   JOURNAL (STORE_JOURNAL="on", and only once the round is registered in the release registry, see below):
//      state        CHECKPOINT (same layout as above: an old build reads it as before)
//      sjc          the journal sequence the checkpoint covers (absent = 0)
//      sj:<slot>    a RING of JOURNAL_MAX records {s, c, h, o, n, at}: o = the exact changes from the previous state,
//                   s = sequence, and (c, h) = the BASE they apply to: the checkpoint sequence and a content hash of
//                   the checkpoint `state`. Replay applies a record ONLY when s is the next sequence after sjc AND
//                   (c, h) match the checkpoint actually stored. If anything else rewrote `state` meanwhile (a
//                   pre-STORE build during a rollback), the hash differs and the records are REFUSED: a stale journal
//                   can never overwrite a newer write. Refused records are kept for forensics in `sjq` (never
//                   replayed) and a checkpoint moves sjc past them so their slots can never become "next" again.
//      ao:<opId>    one ledger record per op (lookups are served from memory; the newest ledgerCap() are kept)
//      appliedOps   kept as a LEGACY MIRROR of the ledger, rewritten at every idle checkpoint (not per op), so an old
//                   build that takes the object over still deduplicates replays
//      sreg         marker: this round is in the release registry (journal content may exist)
//    A state write appends one journal record IN THE SAME put as the op's other keys (atomic); a large change or a
//    full ring writes a checkpoint instead. Every journal or ledger write ARMS THE OBJECT'S ALARM (at most
//    IDLE_CHECKPOINT_MS ahead, never postponing an earlier one), set synchronously in the same turn as the put; the
//    facade's setAlarm/deleteAlarm never move it later while the journal is dirty, and a failed idle checkpoint re-arms
//    it. So an object at rest (hibernated, evicted, dormant) is folded back to a complete legacy image — `state` +
//    `appliedOps` — within that window even if nothing ever touches it again.
//
// RELEASE REGISTRY (the downgrade barrier). Before its first journal-layout write a round registers its code in the
// course catalog (`storereg:<code>`, via the `register` callback) and persists `sreg`; until that succeeds it keeps
// writing the legacy layout. The registry is therefore a superset of every round that may hold non-legacy data. The
// admin drain (worker/storeRelease.ts) visits each registered round on a LEGACY-mode deployment, folds it, verifies
// the physical layout is clean (no sj:/ao:/sjc/sreg keys) and only then removes it from the registry. Registry empty
// = every round is in the exact pre-STORE layout = rollback is safe.
//
// Permanent stale-operation protection does not depend on any of this: per-cell revisions (`cmv:<n>` shards, owned
// by GolfRound) are never evicted and are not touched here.
//
// TEST_MODE: call/key/byte counters, crash points (`crashAfter`), raw test route. `passthrough` = count only.

type Op = ["s", string[], any] | ["d", string[]] | ["m", string[], any];

export const JOURNAL_MAX = 128;            // records before a forced checkpoint
export const JOURNAL_BYTES = 96 * 1024;    // journal bytes before a forced checkpoint
export const ENTRY_MAX_BYTES = 24 * 1024;  // a single change bigger than this is written as a checkpoint
export const IDLE_CHECKPOINT_MS = 30000;   // alarm-driven checkpoint of a non-empty journal, at most this long after its first record
const DEL_CHUNK = 128;                     // keys per delete call (API limit is 128)
const ALARM_RETRY_MS = 5000;               // re-arm delay when an idle checkpoint could not be written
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


// Content hash of a stored state (the journal's base check). Two independent 53-bit lanes (cyrb53) plus the length
// of the JSON form. JSON equality is the right notion: storage round-trips preserve key order and values, and two
// states with the same JSON are the same round data.
function cyrb53(str: string, seed: number): number {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) { const ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507); h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507); h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}
export function stateHash(v: any): string {
  let s: string | undefined; try { s = JSON.stringify(v); } catch { s = undefined; }
  if (s === undefined) s = "\u0000none";
  return s.length.toString(36) + "." + cyrb53(s, 0).toString(36) + "." + cyrb53(s, 0x9e3779b1).toString(36);
}

export type StoreStats = {
  getCalls: number; getKeys: number; putCalls: number; putKeys: number; deleteCalls: number; deleteKeys: number;
  listCalls: number; listRows: number; bytesWritten: number; bytesRead: number;
  journalAppends: number; checkpoints: number; alarmSets: number; ledgerEvictions: number; ledgerMirrors: number;
  folds: number; staleRefused: number;
  writtenByKind: Record<string, number>;
};
const freshStats = (): StoreStats => ({ getCalls: 0, getKeys: 0, putCalls: 0, putKeys: 0, deleteCalls: 0, deleteKeys: 0, listCalls: 0, listRows: 0, bytesWritten: 0, bytesRead: 0, journalAppends: 0, checkpoints: 0, alarmSets: 0, ledgerEvictions: 0, ledgerMirrors: 0, folds: 0, staleRefused: 0, writtenByKind: {} });
const kindOf = (k: string) => { const i = k.indexOf(":"); return i > 0 ? k.slice(0, i + 1) : k; };
const tsOf = (r: any) => Number(r?.ts) || 0;

export type RoundStoreOpts = {
  ledgerCap?: () => number;      // dedup-ledger bound (GolfRound: 1000, or the D04 test seam)
  journal?: boolean;             // true = journal mode requested (STORE_JOURNAL="on"); default false = legacy layout
  register?: (code: string) => Promise<boolean>;   // journal mode: put this round (by code) in the release registry; true once durable
  passthrough?: boolean;         // true = no layout change at all (count only) — the "before" benchmark
  bytes?: boolean;               // count approximate bytes (JSON length) — costs CPU, benchmark only
  test?: boolean;                // TEST_MODE: enables the crash points and the raw test route
  alarms?: boolean;              // schedule the idle checkpoint on the object's alarm (default on)
  idleMs?: number;               // idle-checkpoint window (default IDLE_CHECKPOINT_MS; tests shorten it)
  crashAfter?: number;           // TEST_MODE: arm the crash point at construction (to interrupt the load-time fold)
};

export type LayoutStatus = {
  mode: "legacy" | "journal" | "journal-pending-registration" | "passthrough";
  clean: boolean;                // exact pre-STORE layout: no sj:/ao: keys, no sjc/sreg markers
  journalKeys: number; ledgerKeys: number; sjc: number | null; sreg: boolean; appliedOps: boolean; quarantine: boolean;
  outstanding: number; ledgerDirty: boolean; alarm: number | null;
};

export class RoundStore {
  raw: any;
  opts: RoundStoreOpts;
  stats: StoreStats = freshStats();
  private loaded = false;
  private loading: Promise<void> | null = null;
  private cache: any = undefined;           // authoritative state as of the last write (copy-on-write; never handed out for mutation)
  private seq = 0;                          // last sequence used (journal record or checkpoint)
  private ckSeq = 0;                        // sequence the stored checkpoint covers (`sjc`)
  private ckHash: string | null = null;     // content hash of the stored checkpoint (lazy; valid while jCount == 0 or once set)
  private jCount = 0; private jBytes = 0;   // outstanding journal records / bytes after the checkpoint
  private registered = false;               // journal mode only: `sreg` is durable (or no registry is configured)
  private registering: Promise<void> | null = null; private regRetryAt = 0;
  // ledger: opId -> record, in the legacy map's key order (new ids appended); evicted oldest-ts first, like pruneApplied
  private ledger: Map<string, any> = new Map();
  private aoIds: Set<string> = new Set();   // ids that have their own `ao:` key in storage
  private ledgerDirty = false;              // journal mode: `appliedOps` mirror is behind the ledger
  // alarm bookkeeping: the object's alarm as this instance knows it (undefined = unknown) and the idle deadline
  private alarmKnown: number | null | undefined = undefined;
  private idleTarget: number | null = null;
  // TEST_MODE crash injection: after `crashAfter` more underlying writes, every later write throws (process death)
  crashAfter = -1; crashed = false;
  facade: any;

  constructor(raw: any, opts: RoundStoreOpts = {}) {
    this.raw = raw; this.opts = opts;
    if (opts.test && Number.isFinite(opts.crashAfter)) this.crashAfter = Number(opts.crashAfter);
    const self = this;
    const over: Record<string, any> = {
      get: (k: any, o?: any) => self.get(k, o),
      put: (k: any, v?: any, o?: any) => self.put(k, v, o),
      delete: (k: any, o?: any) => self.del(k, o),
      list: (o?: any) => self.list(o),
      setAlarm: (t: any, o?: any) => self.setAlarmF(t, o),
      deleteAlarm: (o?: any) => self.deleteAlarmF(o),
      // Writes made inside go through this layer, so its copy of `state` follows them; when the transaction fails they
      // are undone on disk and the copy is dropped (the next access reads it again).
      transaction: async (fn: (t: any) => Promise<any>) => { if (!self.opts.passthrough) await self.init(); try { return await raw.transaction(() => fn(self.facade)); } catch (e) { self.invalidate(); throw e; } },
    };
    // An empty proxy target: the trap forwards to the real object, and no proxy invariant can bind to the real
    // object's own (possibly non-configurable) properties.
    this.facade = new Proxy({}, {
      get(_t, prop) {
        if (typeof prop === "string" && hasOwn(over, prop) && (prop !== "setAlarm" && prop !== "deleteAlarm" && prop !== "transaction" || typeof raw[prop] === "function")) return over[prop];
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

  private get wantJournal() { return this.opts.journal === true && !this.opts.passthrough; }
  // Journal layout is written only when requested AND the round is in the release registry.
  get journalOn() { return this.wantJournal && this.registered; }
  private get idleMs() { return Number(this.opts.idleMs) > 0 ? Number(this.opts.idleMs) : IDLE_CHECKPOINT_MS; }
  private cap() { return Math.max(1, (this.opts.ledgerCap ? this.opts.ledgerCap() : 1000) || 1000); }
  private dirty() { return this.jCount > 0 || this.ledgerDirty; }
  private alarmsOn() { return this.opts.alarms !== false && typeof this.raw.setAlarm === "function" && typeof this.raw.getAlarm === "function"; }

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
  private async delChunks(keys: string[]) { for (let i = 0; i < keys.length; i += DEL_CHUNK) await this.rDel(keys.slice(i, i + DEL_CHUNK)); }

  // ---- load -------------------------------------------------------------------------------------------------
  init(): Promise<void> {
    if (this.loaded) return Promise.resolve();
    if (!this.loading) this.loading = this.load().catch((e) => { this.loading = null; this.loaded = false; throw e; });
    return this.loading;
  }
  private async load() {
    if (this.opts.passthrough) { this.loaded = true; return; }
    const [st0, ck0, sreg, leg] = await Promise.all([this.rGet("state"), this.rGet("sjc"), this.rGet("sreg"), this.rGet("appliedOps")]);
    const jl = await this.rList({ prefix: "sj:" });
    const al = await this.rList({ prefix: "ao:" });
    if (this.alarmsOn()) { try { this.alarmKnown = await this.raw.getAlarm(); } catch { this.alarmKnown = undefined; } }
    const ck = Number(ck0) || 0;
    const recs = [...jl.values()].filter((r) => r && Number.isFinite(Number(r.s)));
    const maxS = recs.reduce((a, r) => Math.max(a, Number(r.s)), ck);
    const out = recs.filter((r) => Number(r.s) > ck).sort((a, b) => a.s - b.s);
    // Replay: only the contiguous run after the checkpoint whose recorded base IS the stored checkpoint.
    let st = st0, seq = ck, count = 0, bytes = 0; const stale: any[] = [];
    let h: string | null = null;
    if (out.length) {
      h = stateHash(st0);
      for (const rec of out) {
        if (!stale.length && rec.s === seq + 1 && rec.c === ck && rec.h === h && Array.isArray(rec.o)) { st = applyOps(st, rec.o); seq = rec.s; count++; bytes += Number(rec.n) || 0; }
        else stale.push(rec);
      }
    }
    // ledger: the legacy map (mirror or an old build's ledger) plus per-op keys; the newer record of an id wins
    const ledger = new Map<string, any>();
    if (leg && typeof leg === "object") for (const [id, rec] of Object.entries(leg)) ledger.set(id, rec);
    const aoIds = new Set<string>(); let mirrorBehind = false;
    for (const [k, v] of al) {
      const id = k.slice(3); aoIds.add(id);
      const cur = ledger.get(id);
      if (!cur || tsOf(v) > tsOf(cur)) { ledger.set(id, v); mirrorBehind = true; }
    }
    this.cache = st; this.ckSeq = ck; this.ckHash = h; this.seq = Math.max(seq, maxS);
    this.jCount = count; this.jBytes = bytes;
    this.ledger = ledger; this.aoIds = aoIds;
    this.registered = !!sreg || (this.wantJournal && !this.opts.register);
    this.ledgerDirty = false;
    this.idleTarget = null;
    this.stats.staleRefused += stale.length;
    if (!this.journalOn) {
      // LEGACY: put the exact pre-STORE layout back before anything else reads or writes.
      if (count || stale.length || jl.size || al.size || ck0 != null || sreg != null) await this.foldLegacy(stale, [...jl.keys()], [...al.keys()], count > 0);
    } else {
      if (stale.length) await this.refuseStale(stale);
      if (mirrorBehind || this.pruneLedger().length) this.ledgerDirty = true;
      if (this.dirty()) this.armIdle();
    }
    this.loaded = true;                               // only now: no caller sees the object before the fold/refusal
    this.maybeRegister();
  }

  // Fold everything a journal-mode build left behind into the exact pre-STORE layout. Crash-safe at every step:
  // (1) one atomic put of the materialized state, the merged ledger map, the quarantine and a cover marker (sjc past
  // every record, so a crash before step 2 leaves records that are ignored, never re-applied); (2) delete journal and
  // per-op ledger keys; (3) delete the markers last. A crash anywhere repeats the (idempotent) fold on the next load.
  private async foldLegacy(stale: any[], sjKeys: string[], aoKeys: string[], stateChanged: boolean) {
    const w: Record<string, any> = {};
    if (stateChanged) w.state = this.cache;
    if (aoKeys.length) { this.pruneLedger(); w.appliedOps = this.ledgerObject(); }
    if (stale.length) w.sjq = this.quarantine(stale);
    if (sjKeys.length) w.sjc = ++this.seq;
    if (Object.keys(w).length) await this.safePut(w);
    await this.delChunks([...sjKeys, ...aoKeys]);
    const markers = ["sjc", "sreg"];
    await this.rDel(markers);
    this.seq = 0; this.ckSeq = 0; this.ckHash = null; this.jCount = 0; this.jBytes = 0; this.aoIds.clear(); this.ledgerDirty = false;
    this.registered = this.wantJournal && !this.opts.register;
    this.stats.folds++;
  }
  // JOURNAL: refused (stale) records — kept for forensics, then a checkpoint moves sjc past every stored record so a
  // refused slot can never become "next" again. The checkpoint rewrites the state as it is now (the newer write wins).
  private async refuseStale(stale: any[]) {
    const s = ++this.seq;
    const w: Record<string, any> = { state: this.cache, sjc: s, sjq: this.quarantine(stale) };
    await this.safePut(w);
    this.afterCheckpoint(s);
  }
  private quarantine(stale: any[]) { return { at: Date.now(), sjc: this.ckSeq, records: stale.slice(0, JOURNAL_MAX) }; }

  // The authoritative state, read-only. Callers MUST NOT mutate it (use get("state") for a private copy).
  async peekState(): Promise<any> { if (this.opts.passthrough) return this.rGet("state"); await this.init(); return this.cache; }

  // ---- facade: get ------------------------------------------------------------------------------------------
  async get(k: any, o?: any): Promise<any> {
    if (this.opts.passthrough) return this.rGet(k, o);
    await this.init();
    if (Array.isArray(k)) {
      const special = k.filter((x: string) => x === "state" || x === "sjc" || x === "appliedOps" || String(x).startsWith("ao:"));
      const rest = k.filter((x: string) => !special.includes(x));
      const out: Map<string, any> = rest.length ? await this.rGet(rest, o) : new Map();
      for (const x of special) { const v = await this.get(x, o); if (v !== undefined) out.set(x, v); }
      return out;
    }
    if (k === "state") return this.cache === undefined ? undefined : deepCopy(this.cache);
    if (k === "sjc") return this.ckSeq || undefined;
    if (k === "appliedOps") return this.ledger.size ? this.ledgerObject() : undefined;
    if (typeof k === "string" && k.startsWith("ao:")) { const v = this.ledger.get(k.slice(3)); return v === undefined ? undefined : deepCopy(v); }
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
    for (const x of ["sjc", "sreg", "sjq"]) delete writes[x];       // internal keys: never written by callers
    const ledgerIds: string[] = [];
    for (const x of Object.keys(writes)) if (x.startsWith("ao:")) { const id = x.slice(3); this.ledger.set(id, deepCopy(writes[x])); ledgerIds.push(id); }
    if (hasOwn(writes, "appliedOps")) { const m = writes.appliedOps; this.ledger = new Map(m && typeof m === "object" ? Object.entries(m) : []); if (this.journalOn) { this.ledgerDirty = false; } }
    let evicted: string[] = [];
    if (!this.journalOn) {
      // LEGACY: full state; ledger as the monolithic map, pruned exactly like the pre-STORE pruneApplied.
      if (hasOwn(writes, "state")) { const next = writes.state; this.cache = next === undefined ? undefined : deepCopy(next); this.ckHash = null; }
      if (ledgerIds.length) { for (const id of ledgerIds) delete writes["ao:" + id]; this.pruneLedger(); writes.appliedOps = this.ledgerObject(); }
    } else {
      if (hasOwn(writes, "state")) { const next = writes.state; delete writes.state; this.stageState(next, writes); }
      if (ledgerIds.length) { for (const id of ledgerIds) this.aoIds.add(id); this.ledgerDirty = true; evicted = this.pruneLedger().filter((id) => this.aoIds.has(id)); for (const id of evicted) this.aoIds.delete(id); }
      if (this.dirty()) this.armIdle();                 // same synchronous turn as the put below
    }
    const p = Object.keys(writes).length ? this.safePut(writes, opts) : Promise.resolve();
    const tail: Promise<any>[] = [p];
    if (evicted.length) { this.stats.ledgerEvictions += evicted.length; tail.push(p.then(() => this.delChunks(evicted.map((id) => "ao:" + id)))); }
    this.maybeRegister();
    return Promise.all(tail).then(() => undefined);
  }
  // Evict the oldest entries (by ts, stable) beyond the cap — the pre-STORE pruneApplied rule. Returns evicted ids.
  private pruneLedger(): string[] {
    const cap = this.cap();
    if (this.ledger.size <= cap) return [];
    const ids = [...this.ledger.keys()];
    const sorted = ids.map((id, i) => [id, tsOf(this.ledger.get(id)), i] as [string, number, number]).sort((a, b) => a[1] - b[1] || a[2] - b[2]);
    const evict = sorted.slice(0, ids.length - cap).map((r) => r[0]);
    for (const id of evict) this.ledger.delete(id);
    return evict;
  }
  private ledgerObject() { const o: Record<string, any> = {}; for (const [id, rec] of this.ledger) o[id] = rec; return o; }

  // Decide journal vs checkpoint for a new state value; adds the right keys to `writes` (same put = atomic).
  private stageState(next: any, writes: Record<string, any>): void {
    if (this.cache !== undefined && next !== undefined) {
      const ops = diffFaithful(this.cache, next);
      if (!ops.length) return;                          // nothing changed: nothing to write
      const copy: Op[] = deepCopy(ops);                 // never alias the caller's objects
      const n = jsonLen(copy);
      if (n <= ENTRY_MAX_BYTES && this.jCount < JOURNAL_MAX && this.jBytes + n <= JOURNAL_BYTES) {
        if (this.jCount === 0) { this.seq = Math.max(this.seq, this.ckSeq); if (this.ckHash == null) this.ckHash = stateHash(this.cache); }
        if (this.ckHash != null) {
          const s = this.jCount === 0 ? this.ckSeq + 1 : ++this.seq;
          this.seq = s;
          writes[JKEY(s)] = { s, c: this.ckSeq, h: this.ckHash, o: copy, n, at: Date.now() };
          this.cache = applyOps(this.cache, copy);
          this.jCount++; this.jBytes += n; this.stats.journalAppends++;
          return;
        }
      }
    }
    // Checkpoint: the full state plus the sequence it covers, in the same put.
    const s = ++this.seq;
    writes.state = next; writes.sjc = s;
    this.cache = next === undefined ? undefined : deepCopy(next);
    this.afterCheckpoint(s);
  }
  // rPut, with a synchronous throw (crash point, unserializable value) turned into a rejection; any failure drops
  // the in-memory copy so the next access reloads from storage. (In workerd a failed write also breaks the object's
  // output gate, so nothing after it is acknowledged.)
  private safePut(entries: Record<string, any>, opts?: any): Promise<any> {
    let p: Promise<any>;
    try { p = this.rPut(entries, opts); } catch (e) { p = Promise.reject(e); }
    return p.catch((e) => { this.invalidate(); throw e; });
  }
  private invalidate() { this.loaded = false; this.loading = null; this.cache = undefined; this.jCount = 0; this.ledgerDirty = false; }
  // The covered ring slots are simply reused by later records (nothing is deleted).
  private afterCheckpoint(s: number) {
    this.ckSeq = s; this.seq = Math.max(this.seq, s); this.jCount = 0; this.jBytes = 0; this.ckHash = null; this.stats.checkpoints++;
  }

  // Idle checkpoint: fold the journal into `state` and refresh the legacy `appliedOps` mirror, in one atomic put.
  checkpoint(): Promise<any> {
    if (this.opts.passthrough || !this.loaded || !this.journalOn || !this.dirty()) return Promise.resolve();
    const w: Record<string, any> = {};
    let s = 0;
    if (this.jCount && this.cache !== undefined) { s = ++this.seq; w.state = this.cache; w.sjc = s; }
    if (this.ledgerDirty) { w.appliedOps = this.ledgerObject(); this.stats.ledgerMirrors++; }
    if (!Object.keys(w).length) return Promise.resolve();
    const p = this.safePut(w);
    if (s) this.afterCheckpoint(s);
    this.ledgerDirty = false;
    if (!this.dirty()) this.idleTarget = null;
    return p;
  }

  // ---- alarm: the idle-checkpoint guarantee -----------------------------------------------------------------
  // The object's alarm must fire within idleMs of the first dirty write. Set synchronously (same turn as the put,
  // so the runtime commits it with the write); never postpones an earlier alarm (position sweep, tournament retry).
  private armIdle() {
    if (!this.alarmsOn() || this.idleTarget != null) return;
    const target = Date.now() + this.idleMs; this.idleTarget = target;
    if (this.alarmKnown !== undefined) {
      if (this.alarmKnown == null || this.alarmKnown > target) this.setRaw(target);
      return;
    }
    (async () => {                                     // alarm unknown (init could not read it): read, then set
      const cur = await this.raw.getAlarm(); this.alarmKnown = cur;
      if (cur == null || cur > target) this.setRaw(target);
    })().catch(() => { this.idleTarget = null; });
  }
  private setRaw(t: number) {
    try { this.writeGuard(); } catch { this.idleTarget = null; return; }
    this.alarmKnown = t; this.stats.alarmSets++;
    Promise.resolve(this.raw.setAlarm(t)).catch(() => { this.idleTarget = null; this.alarmKnown = undefined; });
  }
  // Facade setAlarm/deleteAlarm (GolfRound, tournament.ts): while the journal is dirty, never later than the deadline.
  private setAlarmF(t: any, o?: any) {
    let at = typeof t === "number" ? t : (t instanceof Date ? t.getTime() : Number(t));
    if (this.journalOn && this.dirty() && this.idleTarget != null && at > this.idleTarget) at = this.idleTarget;
    this.alarmKnown = at;
    return this.raw.setAlarm(at, o);
  }
  private deleteAlarmF(o?: any) {
    if (this.journalOn && this.dirty() && this.idleTarget != null) { this.alarmKnown = this.idleTarget; return this.raw.setAlarm(this.idleTarget, o); }
    this.alarmKnown = null;
    return this.raw.deleteAlarm(o);
  }
  // Called first thing from the object's alarm() handler (the runtime has consumed the alarm). A failed checkpoint
  // re-arms the alarm, so a dirty journal is never left without a pending wake-up.
  async onAlarm(): Promise<void> {
    this.alarmKnown = null; this.idleTarget = null;
    try { await this.init(); await this.checkpoint(); }
    finally {
      if (!this.loaded || this.dirty()) {
        if (this.alarmsOn()) { this.idleTarget = Date.now() + ALARM_RETRY_MS; this.setRaw(this.idleTarget); }
      }
    }
  }

  // ---- release registry ---------------------------------------------------------------------------------------
  private maybeRegister() {
    if (!this.wantJournal || this.registered || this.registering || !this.opts.register || !this.loaded) return;
    const code = this.cache && typeof this.cache.code === "string" ? this.cache.code : "";
    if (!code || Date.now() < this.regRetryAt) return;
    this.registering = (async () => {
      const okReg = await this.opts.register!(code);
      if (!okReg) throw new Error("register refused");
      this.writeGuard();
      await this.raw.put("sreg", { at: Date.now() });
      if (this.loaded) this.registered = true;        // from the next write on, the journal layout is used
    })().catch(() => { this.regRetryAt = Date.now() + 30000; }).finally(() => { this.registering = null; });
  }

  // ---- facade: delete / list --------------------------------------------------------------------------------
  async del(k: any, o?: any): Promise<any> {
    if (this.opts.passthrough) { const keys = Array.isArray(k) ? k : [k]; const r = await this.rDel(keys, o); return Array.isArray(k) ? r : !!r; }
    await this.init();
    const keys: string[] = (Array.isArray(k) ? [...k] : [k]).filter((x) => x !== "sjc" && x !== "sreg" && x !== "sjq");
    if (keys.includes("state")) {
      const j = await this.rList({ prefix: "sj:" });
      keys.push(...j.keys()); if (this.ckSeq) keys.push("sjc");
      this.cache = undefined; this.jCount = 0; this.jBytes = 0; this.ckSeq = 0; this.seq = 0; this.ckHash = null;
    }
    let ledgerTouched = false;
    for (const x of [...keys]) if (x.startsWith("ao:")) {
      const id = x.slice(3); this.ledger.delete(id); ledgerTouched = true;
      if (!this.journalOn || !this.aoIds.has(id)) keys.splice(keys.indexOf(x), 1); else this.aoIds.delete(id);
    }
    if (keys.includes("appliedOps")) { this.ledger.clear(); ledgerTouched = false; }
    let r: any = 0;
    if (ledgerTouched && !this.journalOn) await this.safePut({ appliedOps: this.ledgerObject() });
    else if (ledgerTouched) { this.ledgerDirty = true; this.armIdle(); }
    if (keys.length) r = await this.rDel([...new Set(keys)], o);
    return Array.isArray(k) ? r : !!r;
  }
  list(o?: any): Promise<Map<string, any>> { return this.rList(o); }

  // ---- release barrier ----------------------------------------------------------------------------------------
  // Physical layout as stored (raw reads, not the in-memory view).
  async layoutStatus(): Promise<LayoutStatus> {
    const mode: LayoutStatus["mode"] = this.opts.passthrough ? "passthrough" : this.journalOn ? "journal" : this.wantJournal ? "journal-pending-registration" : "legacy";
    const [jl, al, ck, sreg, ao, q] = await Promise.all([this.raw.list({ prefix: "sj:" }), this.raw.list({ prefix: "ao:" }), this.raw.get("sjc"), this.raw.get("sreg"), this.raw.get("appliedOps"), this.raw.get("sjq")]);
    let alarm: number | null = null; try { alarm = this.alarmsOn() ? await this.raw.getAlarm() : null; } catch { /* */ }
    return { mode, clean: jl.size === 0 && al.size === 0 && ck == null && sreg == null, journalKeys: jl.size, ledgerKeys: al.size, sjc: ck == null ? null : Number(ck), sreg: sreg != null, appliedOps: ao != null, quarantine: q != null, outstanding: this.jCount, ledgerDirty: this.ledgerDirty, alarm };
  }
  // Drain step for one round (legacy deployments only): fold to the exact pre-STORE layout and report the result.
  async drainFold(): Promise<{ ok: boolean; error?: string; status: LayoutStatus }> {
    await this.init();
    if (this.journalOn || this.wantJournal) return { ok: false, error: "journal-enabled", status: await this.layoutStatus() };
    let status = await this.layoutStatus();
    if (!status.clean) { this.invalidate(); await this.init(); status = await this.layoutStatus(); }
    return { ok: status.clean, status };
  }

  // ---- diagnostics / tests ----------------------------------------------------------------------------------
  info() { return { loaded: this.loaded, mode: this.opts.passthrough ? "passthrough" : this.journalOn ? "journal" : this.wantJournal ? "journal-pending-registration" : "legacy", seq: this.seq, checkpointSeq: this.ckSeq, journalRecords: this.jCount, journalBytes: this.jBytes, ledgerSize: this.ledger.size, ledgerKeys: this.aoIds.size, ledgerDirty: this.ledgerDirty, registered: this.registered, idleTarget: this.idleTarget }; }
  resetStats() { this.stats = freshStats(); }
  // TEST_MODE route (GolfRound forwards `/__store` here). Raw reads/writes bypass this layer (to seed an old-format
  // round or inspect the physical layout); crash points stop all later writes, as a process death would.
  async testRoute(body: any): Promise<Response> {
    const out: any = { ok: true };
    if (body.seedRaw) { const e = body.seedRaw; for (const [k, v] of Object.entries(e)) { if (v === null) await this.raw.delete(k); else await this.raw.put(k, v); } }
    if (body.crashAfter != null) { this.crashAfter = Number(body.crashAfter); this.crashed = false; }
    if (body.reload) { this.invalidate(); try { await this.init(); } catch (e: any) { out.reloadError = String(e?.message || e); } }
    if (body.checkpoint) await this.checkpoint();
    if (body.fold) out.fold = await this.drainFold();
    if (body.dumpRaw) { const m: Map<string, any> = await this.raw.list(body.prefix ? { prefix: String(body.prefix) } : undefined); out.raw = Object.fromEntries(m); }
    if (body.rawKeys) { const m: Map<string, any> = await this.raw.list(); out.keys = [...m.keys()]; out.sizes = Object.fromEntries([...m].map(([k, v]) => [k, jsonLen(v)])); }
    if (body.layout) out.layout = await this.layoutStatus();
    if (body.stats) out.stats = this.stats;
    if (body.info) out.info = this.info();
    if (body.resetStats) this.resetStats();
    return Response.json(out);
  }
}
