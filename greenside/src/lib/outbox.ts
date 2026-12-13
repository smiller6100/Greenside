// Package B B-1 — the durable scoring OUTBOX. Every scoring mutation is persisted here FIRST (before it is
// presented as locally saved), so a weak-signal/offline edit is never lost across reload, app termination,
// or multiple tabs. The outbox drives the WebSocket `op` protocol: each entry carries a globally-unique
// opId (idempotent server apply), an authorship `scorer` (a stable per-device id, for deterministic conflict
// resolution), a per-cell monotonic `seq` (a device's own newer correction supersedes), and a `basis` (the
// server revision last observed, so a stale edit can't overwrite a newer acknowledged correction). It also
// carries an `authId` (the account+player identity the edit was authorized under) so a pending op is NEVER
// replayed under a DIFFERENT identity after an account switch, logout, or credential rotation.
//
// Storage: IndexedDB (atomic per-key writes, real capacity, shared across tabs) with an in-memory fallback
// when IndexedDB is unavailable (and an injectable backend for tests). localStorage is deliberately NOT the
// primary store — it lacks the atomicity/capacity/cross-tab guarantees this subsystem needs.

export type OutboxEntry = {
  opId: string; code: string; env: string; scorer: string; authId: string;
  kind: "score" | "clear" | "stat" | "teamScore"; player: string; hole: number; key?: string; group?: string;
  value: any; seq: number; basis: number; savedAt: number;
  acked?: boolean; conflict?: boolean; serverRev?: number;
};

export interface Backend {
  get(key: string): Promise<any>;
  set(key: string, val: any): Promise<void>;
  del(key: string): Promise<void>;
  keys(prefix: string): Promise<string[]>;
}

// ---- in-memory backend (fallback + tests) ----
function memBackend(): Backend {
  const m = new Map<string, any>();
  return {
    async get(k) { return m.has(k) ? JSON.parse(JSON.stringify(m.get(k))) : null; },
    async set(k, v) { m.set(k, JSON.parse(JSON.stringify(v))); },
    async del(k) { m.delete(k); },
    async keys(prefix) { return [...m.keys()].filter((k) => k.startsWith(prefix)); },
  };
}

// ---- IndexedDB backend (browser) ----
function idbBackend(): Backend {
  const DB = "gss-outbox", STORE = "kv";
  let dbp: Promise<IDBDatabase> | null = null;
  const open = () => (dbp ||= new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { const db = r.result; if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE); };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  }));
  const tx = async (mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest) => {
    const db = await open();
    return new Promise<any>((resolve, reject) => {
      const t = db.transaction(STORE, mode); const s = t.objectStore(STORE); const req = fn(s);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      t.onabort = () => reject(t.error);
    });
  };
  return {
    async get(k) { return (await tx("readonly", (s) => s.get(k))) ?? null; },
    async set(k, v) { await tx("readwrite", (s) => s.put(v, k)); },
    async del(k) { await tx("readwrite", (s) => s.delete(k)); },
    async keys(prefix) { const all: string[] = await tx("readonly", (s) => s.getAllKeys()); return (all || []).filter((k) => String(k).startsWith(prefix)); },
  };
}

let backendIsDurable = false;
let backend: Backend = (() => { try { if (typeof indexedDB !== "undefined") { backendIsDurable = true; return idbBackend(); } return memBackend(); } catch { backendIsDurable = false; return memBackend(); } })();
// Test seam: inject a backend (e.g. in-memory). `durable` states whether it survives a reload (IndexedDB);
// the in-memory fallback does NOT, and callers must not show a "saved durably" indication over it.
export function __setBackend(b: Backend, durable = false) { backend = b; backendIsDurable = durable; }
// Whether the outbox is backed by durable (reload-surviving) storage. False on the in-memory fallback, so
// the UI can avoid a FALSE durable-save indication when IndexedDB is unavailable.
export function durable(): boolean { return backendIsDurable; }

const opKey = (id: string) => "op:" + id;
const cKey = (code: string, ck: string) => "cell:" + code + ":" + ck;

// The cell a mutation targets. Score and clear share one cell; stats and team scores are their own cells.
export function cellKeyFor(kind: string, player: string, hole: number, key?: string, group?: string): string {
  if (kind === "teamScore") return `team:${group || ""}:${hole}`;
  if (kind === "stat") return `stat:${key || ""}:${player}:${hole}`;
  return `score:${player}:${hole}`;
}

async function getCell(code: string, ck: string): Promise<{ seq: number; basis: number }> {
  return (await backend.get(cKey(code, ck))) || { seq: 0, basis: 0 };
}

// Build the next op for a cell (advances the per-cell sequence; basis = last acknowledged server revision).
export async function makeOp(args: { code: string; env: string; scorer: string; authId: string; kind: OutboxEntry["kind"]; player: string; hole: number; value: any; key?: string; group?: string }): Promise<OutboxEntry> {
  const ck = cellKeyFor(args.kind, args.player, args.hole, args.key, args.group);
  const cell = await getCell(args.code, ck);
  const seq = cell.seq + 1;
  const opId = `${args.code}:${ck}:${args.scorer}:${seq}:${Math.random().toString(36).slice(2, 8)}`;
  return { opId, code: args.code, env: args.env, scorer: args.scorer, authId: args.authId, kind: args.kind, player: args.player, hole: args.hole, key: args.key, group: args.group, value: args.value, seq, basis: cell.basis, savedAt: Date.now() };
}

// Persist the op durably BEFORE it is presented as saved. Returns false on a storage failure (the caller must
// surface it, never treat a failed write as saved). Advances the per-cell seq so the next edit supersedes.
export async function enqueue(e: OutboxEntry): Promise<boolean> {
  try {
    await backend.set(opKey(e.opId), e);
    const ck = cellKeyFor(e.kind, e.player, e.hole, e.key, e.group);
    const cell = await getCell(e.code, ck);
    await backend.set(cKey(e.code, ck), { seq: Math.max(cell.seq, e.seq), basis: cell.basis });
    return true;
  } catch { return false; }
}

// A durable server ACK (sent after the DO persisted the op): drop the op from the outbox and advance the
// cell basis to the acknowledged revision.
export async function markAcked(code: string, opId: string, rev: number): Promise<void> {
  const e: OutboxEntry = await backend.get(opKey(opId)); if (!e) return;
  await backend.del(opKey(opId));
  const ck = cellKeyFor(e.kind, e.player, e.hole, e.key, e.group);
  const cell = await getCell(code, ck);
  await backend.set(cKey(code, ck), { seq: cell.seq, basis: Math.max(cell.basis, rev || 0) });
}

// A server CONFLICT (a newer acknowledged value exists): stop retrying this op, but keep it (acked+conflict)
// so the UI can show a recovery path that preserves the golfer's entered value. Advance the basis so a later
// edit from this device is based on the authoritative revision.
export async function markConflict(code: string, opId: string, serverRev: number): Promise<void> {
  const e: OutboxEntry = await backend.get(opKey(opId)); if (!e) return;
  e.acked = true; e.conflict = true; e.serverRev = serverRev;
  await backend.set(opKey(opId), e);
  const ck = cellKeyFor(e.kind, e.player, e.hole, e.key, e.group);
  const cell = await getCell(code, ck);
  await backend.set(cKey(code, ck), { seq: cell.seq, basis: Math.max(cell.basis, serverRev || 0) });
}

async function entries(code: string): Promise<OutboxEntry[]> {
  const keys = await backend.keys("op:");
  const out: OutboxEntry[] = [];
  for (const k of keys) { const e = await backend.get(k); if (e && e.code === code) out.push(e); }
  return out;
}

// Unacknowledged ops to REPLAY, ordered. Scoped to the current authorization identity: an op made under a
// different account/player identity is never replayed under this one (account switch / logout / rotation).
export async function pending(code: string, authId: string): Promise<OutboxEntry[]> {
  return (await entries(code))
    .filter((e) => !e.acked && (!authId || e.authId === authId))
    .sort((a, b) => a.savedAt - b.savedAt || a.seq - b.seq);
}

// Unresolved conflicts for this round (for the recovery UI).
export async function conflicts(code: string): Promise<OutboxEntry[]> {
  return (await entries(code)).filter((e) => e.conflict && e.serverRev != null);
}

// How many ops are still waiting to synchronize for this identity (for the subtle sync indicator).
export async function pendingCount(code: string, authId: string): Promise<number> {
  return (await pending(code, authId)).length;
}

// Resolve a conflict by dropping the losing op (the golfer accepted the authoritative value).
export async function resolveConflict(opId: string): Promise<void> {
  try { await backend.del(opKey(opId)); } catch { /* */ }
}
