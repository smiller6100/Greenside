// Package B B-1 — the durable scoring OUTBOX (B1-C01/C02/C06 hardened).
//
// Every scoring mutation is persisted here FIRST (before it is presented as locally saved), so a weak-signal
// / offline edit is never lost across reload, app termination, or multiple tabs. The outbox drives the
// WebSocket `op` protocol. Each entry carries: a globally-unique `opId` (idempotent server apply); an
// authorship `scorer` (stable per-device id, for deterministic conflict resolution); a per-cell monotonic
// `seq`; a `basis` (the server revision last observed); and an `authId` (the account+player identity the
// edit was authorized under) so a pending op is NEVER replayed under a different identity.
//
// Storage: IndexedDB. Writes resolve ONLY on transaction COMMIT (`oncomplete`) — not on request success —
// and aborts/errors/blocked opens/unavailable storage are surfaced, never treated as durable (B1-C01).
// Sequence allocation and op persistence happen in ONE transaction (B1-C02), so concurrent tabs cannot
// allocate the same sequence. Cell metadata is keyed by round + env + authId + scorer + target cell.

export type OutboxEntry = {
  opId: string; code: string; env: string; scorer: string; authId: string;
  kind: "score" | "clear" | "stat" | "teamScore" | "pick"; player: string; hole: number; key?: string; group?: string;
  value: any; seq: number; basis: number; savedAt: number;
  /** Numbered above every change the phone held for the cell under any seat (putNewOp). Absent: queued by an earlier build. */
  across?: boolean;
  acked?: boolean; conflict?: boolean; serverRev?: number; serverValue?: any;
  /** Why the round could not take this change when last asked ("round-gone", "round-ended", "no-access"). It stays queued:
      this is what the golfer is told, not a refusal, and it is cleared as soon as the round answers again. */
  unavailable?: string; unavailableAt?: number;
  rejected?: string;   // Obligation 3 — a TERMINAL server rejection (e.g. forbidden/bad-strokes): kept, never replayed, surfaced for discard
  // A1 — format-specific wire fields that must travel with the op on replay (e.g. a Ryder Cup op's
  // expectedCourseId and a finalized-Cup correction reason). Opaque to the outbox.
  extra?: Record<string, unknown>;
  // P0-CUP — the exact authorization context the op was made under (account, seat, credential FINGERPRINTS,
  // Cup code — never a secret). A transport re-verifies it immediately before every transmission; an op is never
  // sent under a different account, seat, credential or Cup. Absent on ops queued before P0-CUP.
  ctx?: Record<string, string>;
};

// A1 — the outbox is SHARED by every scoring entity. Round ops use the bare round code; a Ryder Cup's ops use
// "cup:<code>" (the CupEvent socket replays them — see lib/cupOps). `group` scopes a Cup op to its match.
export const CUP_PREFIX = "cup:";
export const isCupCode = (code: string) => String(code || "").startsWith(CUP_PREFIX);
// A side-game PICK (wolf partner, Bingo Bango Bongo winner, press) is held in this same outbox, under the same
// round + identity scoping, sequence allocation and commit-or-throw durability as a score. `key` names the pick
// ("w:<hole>", "b:<hole>:<award>", "p:<game>:<hole>"), `value` is the value wanted, `extra` carries its wire fields.
// The score-facing readers below (pending / conflicts / rejections / unsettledRoundCodes) leave picks out, so the
// scorecard's own indicators, league sync reports and statistics eligibility never count a pick as a score.
export const isPick = (e: { kind?: string } | null | undefined) => !!e && e.kind === "pick";
export type OpScope = "scores" | "picks" | "all";
const inScope = (e: OutboxEntry, scope: OpScope) => scope === "all" || (scope === "picks") === isPick(e);

// A backend runs a unit of work inside a single durable transaction and resolves on COMMIT.
export interface Backend {
  durable: boolean;
  // Run fn with a simple key/value store inside ONE transaction; resolves after the transaction commits.
  tx<T>(mode: "readonly" | "readwrite", fn: (s: KV) => Promise<T>): Promise<T>;
}
export interface KV {
  get(key: string): Promise<any>;
  getAll(): Promise<{ key: string; val: any }[]>;
  put(key: string, val: any): void;   // queued in the transaction; durability is on commit
  del(key: string): void;
}

// ---- in-memory backend (fallback + tests). Not durable across reload. ----
function memBackend(): Backend {
  const m = new Map<string, any>();
  return {
    durable: false,
    async tx(_mode, fn) {
      // Snapshot so a thrown fn rolls back (approximates transaction abort semantics).
      const snap = new Map(m);
      const kv: KV = {
        async get(k) { return m.has(k) ? JSON.parse(JSON.stringify(m.get(k))) : null; },
        async getAll() { return [...m.entries()].map(([key, val]) => ({ key, val: JSON.parse(JSON.stringify(val)) })); },
        put(k, v) { m.set(k, JSON.parse(JSON.stringify(v))); },
        del(k) { m.delete(k); },
      };
      try { return await fn(kv); } catch (e) { m.clear(); for (const [k, v] of snap) m.set(k, v); throw e; }
    },
  };
}

// ---- IndexedDB backend (browser). Resolves on COMMIT; surfaces abort/error/blocked. ----
const OPEN_TIMEOUT_MS = 6000;
function idbBackend(): Backend {
  const DB = "gss-outbox", STORE = "kv";
  let dbp: Promise<IDBDatabase> | null = null;
  let broken = false;   // P0-CUP — IndexedDB can't be opened here (private mode / disabled): report NOT durable
  const open = () => (dbp ||= new Promise<IDBDatabase>((resolve, reject) => {
    let req: IDBOpenDBRequest, late = false;
    try { req = indexedDB.open(DB, 1); } catch (e) { broken = true; reject(e); return; }
    // Storage that never answers is a failure too: the change waited for good while the card showed it as entered.
    // Nothing has been written yet, so giving up here cannot lose or double anything.
    const slow = setTimeout(() => { late = true; reject(new Error("idb-open-timeout")); }, OPEN_TIMEOUT_MS);
    req.onupgradeneeded = () => { const db = req.result; if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE); };
    req.onsuccess = () => { clearTimeout(slow); const db = req.result; if (late) { db.close(); return; } broken = false; db.onclose = () => { dbp = null; }; resolve(db); };
    req.onerror = () => { clearTimeout(slow); broken = true; reject(req.error || new Error("idb-open-error")); };
    req.onblocked = () => { clearTimeout(slow); late = true; reject(new Error("idb-blocked")); };
  }).catch((e) => { dbp = null; throw e; }));   // a refusal is not remembered: the next change asks again
  return {
    get durable() { return !broken; },
    async tx(mode, fn) {
      let db = await open(), t: IDBTransaction;
      // The phone can drop the connection while the app is in the background; every later use then throws. It used to be
      // kept for good, so nothing could be stored or read until a reload. Opened again, once per use.
      try { t = db.transaction(STORE, mode); } catch { dbp = null; db = await open(); t = db.transaction(STORE, mode); }
      // Collect pending writes and apply them within the transaction; resolve on oncomplete (COMMIT).
      return new Promise<any>((resolve, reject) => {
        const store = t.objectStore(STORE);
        let result: any; let failed = false;
        const req = <T>(r: IDBRequest<T>) => new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
        const kv: KV = {
          get: (k) => req(store.get(k)).then((v) => (v ?? null)),
          getAll: async () => { const keys = await req(store.getAllKeys() as IDBRequest<IDBValidKey[]>); const vals = await req(store.getAll() as IDBRequest<any[]>); return keys.map((key, i) => ({ key: String(key), val: vals[i] })); },
          put: (k, v) => { store.put(v, k); },
          del: (k) => { store.delete(k); },
        };
        // Run the work, THEN let the transaction commit; resolve only on oncomplete.
        Promise.resolve(fn(kv)).then((r) => { result = r; }).catch((e) => { failed = true; try { t.abort(); } catch { /* */ } reject(e); });
        t.oncomplete = () => { if (!failed) resolve(result); };
        t.onabort = () => { if (!failed) reject(t.error || new Error("idb-abort")); };
        t.onerror = () => { if (!failed) reject(t.error || new Error("idb-error")); };
      });
    },
  };
}

let backend: Backend = (() => { try { return typeof indexedDB !== "undefined" ? idbBackend() : memBackend(); } catch { return memBackend(); } })();
// Test seam: inject a backend. Pass a Backend implementing tx(); its `durable` flag states reload-survival.
export function __setBackend(b: Backend) { backend = b; }
export function durable(): boolean { return backend.durable; }

const opKey = (id: string) => "op:" + id;
// Cell metadata is scoped by round + env + authId + scorer + target cell (B1-C02/C06).
function cellMetaKey(code: string, env: string, authId: string, scorer: string, ck: string): string {
  return `cell:${code}:${env}:${authId}:${scorer}:${ck}`;
}
export function cellKeyFor(kind: string, player: string, hole: number, key?: string, group?: string): string {
  if (kind === "teamScore") return `team:${group || ""}:${hole}`;
  if (kind === "pick") return `pick:${key || ""}`;   // the round's own key for the pick (worker/roundPicks.ts)
  // A1 — a group-scoped (Ryder Cup match) score/stat cell carries the match id so the same golfer in two
  // matches (or the "A"/"B" team-ball slot in every match) never shares a cell. Round cells have no group here.
  const g = group ? `@${group}` : "";
  if (kind === "stat") return `stat:${key || ""}:${player}:${hole}${g}`;
  return `score:${player}:${hole}${g}`;
}

// B1-C01/C02 — allocate the per-cell SEQUENCE and persist the op ATOMICALLY in one transaction, resolving on
// COMMIT. `basis` is supplied by the caller — the authoritative server revision last observed for this cell
// (from broadcast state.cellMeta), so an incoming broadcast naturally updates the basis of the next edit
// (B1-C04). The cell record here tracks ONLY the monotonic seq, so concurrent tabs cannot reuse a sequence.
// Returns the entry on durable success; THROWS on storage failure (caller must surface it, never show saved).
export type EnqueueArgs = { code: string; env: string; scorer: string; authId: string; kind: OutboxEntry["kind"]; player: string; hole: number; value: any; key?: string; group?: string; basis: number; extra?: Record<string, unknown>; ctx?: Record<string, string> };
async function putNewOp(s: KV, args: EnqueueArgs): Promise<OutboxEntry> {
  const ck = cellKeyFor(args.kind, args.player, args.hole, args.key, args.group);
  const mk = cellMetaKey(args.code, args.env, args.authId, args.scorer, ck);
  // The round knows this phone as ONE author, whatever seat or sign-in the change was made under, and the author's highest
  // sequence wins. So a new change is numbered above every change this phone has made for the cell, delivered (each seat's
  // "cell:" record) or still held: it is never put up for review against the same phone's own older one, and when an older one
  // from an earlier seat is sent later, it conflicts and the golfer is asked, instead of replacing the newer score.
  let top = ((await s.get(mk)) || { seq: 0 }).seq;
  // Held changes are sent in the order they were made, and `savedAt` is that order. Two changes in one millisecond ("Set putts
  // to 3" with the lower strokes), or a clock set back, must not lose it: `seq` counts one cell and says nothing between two,
  // and strokes sent before their putts are refused. So a change is always later than every one still held for the round.
  let at = Date.now();
  for (const r of await s.getAll()) {
    const e = r.val as OutboxEntry;
    if (r.key.startsWith(`cell:${args.code}:${args.env}:`) && r.key.endsWith(`:${args.scorer}:${ck}`)) top = Math.max(top, Number(r.val?.seq) || 0);
    if (r.key.startsWith("op:") && e && e.code === args.code) at = Math.max(at, (Number(e.savedAt) || 0) + 1);
    if (r.key.startsWith("op:") && e && e.code === args.code && e.env === args.env && e.scorer === args.scorer && cellKeyFor(e.kind, e.player, e.hole, e.key, e.group) === ck) top = Math.max(top, Number(e.seq) || 0);
  }
  const seq = top + 1;
  const opId = `${args.code}:${args.env}:${args.authId}:${ck}:${args.scorer}:${seq}:${Math.random().toString(36).slice(2, 8)}`;
  const entry: OutboxEntry = { opId, code: args.code, env: args.env, scorer: args.scorer, authId: args.authId, kind: args.kind, player: args.player, hole: args.hole, key: args.key, group: args.group, value: args.value, seq, basis: Math.max(0, Number(args.basis) || 0), savedAt: at, across: true, ...(args.extra ? { extra: args.extra } : {}), ...(args.ctx ? { ctx: args.ctx } : {}) };
  s.put(opKey(opId), entry);
  s.put(mk, { seq });
  return entry;
}
export async function enqueueOp(args: EnqueueArgs): Promise<OutboxEntry> {
  return backend.tx("readwrite", (s) => putNewOp(s, args));
}

// A side-game pick states the value WANTED for one key, so only the newest one for that key matters: in the SAME
// transaction that stores the new pick, every earlier pick this identity still holds for the key (waiting, or
// refused and not yet dismissed) is removed. An earlier one already on its way is harmless: the round applies them in
// order, and the same author's newer sequence wins. THROWS on storage failure (nothing is removed then).
export async function enqueuePick(args: EnqueueArgs): Promise<OutboxEntry> {
  return backend.tx("readwrite", async (s) => {
    const ck = cellKeyFor("pick", "", args.hole, args.key);
    for (const r of await s.getAll()) {
      const e = r.val as OutboxEntry;
      if (r.key.startsWith("op:") && isPick(e) && e.code === args.code && e.authId === args.authId && cellKeyFor("pick", "", e.hole, e.key) === ck) s.del(r.key);
    }
    return putNewOp(s, { ...args, kind: "pick", player: "" });
  });
}
// This identity's picks the round refused for good (kept until the golfer dismisses or retries them).
export async function refusedPicks(code: string, authId: string): Promise<OutboxEntry[]> {
  if (!authId) return [];
  return (await entries(code)).filter((e) => isPick(e) && e.rejected != null && e.authId === authId).sort((a, b) => a.savedAt - b.savedAt);
}
// How many picks for this round this DEVICE holds under some OTHER identity (another account, signed out, or another
// seat). They are never sent or shown under the current one; the count lets the screen say that they exist.
export async function picksHeldElsewhere(code: string, authId: string): Promise<number> {
  return (await entries(code)).filter((e) => isPick(e) && !e.acked && e.authId !== authId).length;
}
// The round is gone or closed for good: this identity's waiting picks can never be delivered. They are kept, flagged,
// so the golfer is told (never dropped). Returns how many were flagged. THROWS on storage failure.
export async function refusePendingPicks(code: string, authId: string, error: string): Promise<number> {
  if (!authId) return 0;
  return backend.tx("readwrite", async (s) => {
    let n = 0;
    for (const r of await s.getAll()) {
      const e = r.val as OutboxEntry;
      if (r.key.startsWith("op:") && isPick(e) && e.code === code && e.authId === authId && !e.acked) { e.acked = true; e.rejected = error; s.put(r.key, e); n++; }
    }
    return n;
  });
}

// The round said it cannot take changes (gone, closed for good, not open to this sign-in): this identity's waiting
// changes for it are marked with the reason and STAY queued. `why` null clears the mark (the round answered again).
// Resolves to how many entries were changed. THROWS on storage failure.
export async function markUnavailable(code: string, authId: string, why: string | null): Promise<number> {
  if (!authId) return 0;
  return backend.tx("readwrite", async (s) => {
    let n = 0;
    for (const r of await s.getAll()) {
      const e = r.val as OutboxEntry;
      if (!r.key.startsWith("op:") || !e || e.code !== code || e.authId !== authId || e.acked) continue;
      if (why) { e.unavailable = why; e.unavailableAt = Date.now(); } else if (e.unavailable) { delete e.unavailable; delete e.unavailableAt; } else continue;
      s.put(r.key, e); n++;
    }
    return n;
  });
}
const accountOf = (authId: string) => String(authId || "").split(":")[0];
const unsettled = (e: OutboxEntry) => !e.acked || !!e.conflict || e.rejected != null;
// How many score changes for this round this DEVICE holds under some OTHER sign-in. Only the count is given.
export async function scoresHeldElsewhere(code: string, authId: string): Promise<number> {
  return (await entries(code)).filter((e) => !isPick(e) && !e.acked && accountOf(e.authId) !== accountOf(authId)).length;
}
// This sign-in's own unsettled changes for this round made under another seat (or before a seat was taken).
export async function heldUnderOtherSeats(code: string, authId: string): Promise<OutboxEntry[]> {
  if (!authId) return [];
  return (await entries(code)).filter((e) => unsettled(e) && e.authId !== authId && accountOf(e.authId) === accountOf(authId)).sort((a, b) => a.savedAt - b.savedAt);
}
// The golfer's own decision to give up changes that could not be delivered: exactly the ones they were shown, and only
// while they are still this sign-in's (any seat) and still unsettled. THROWS on storage failure (nothing is removed then).
export async function discardOwn(opIds: string[], authId: string): Promise<number> {
  return backend.tx("readwrite", async (s) => {
    let n = 0;
    for (const id of opIds) { const e: OutboxEntry = await s.get(opKey(id)); if (e && authId && accountOf(e.authId) === accountOf(authId) && unsettled(e)) { s.del(opKey(id)); n++; } }
    return n;
  });
}
// Everything this device holds, all rounds and identities. Callers must filter by identity before showing anything.
export async function allEntries(): Promise<OutboxEntry[]> {
  return backend.tx("readonly", async (s) => (await s.getAll()).filter((r) => r.key.startsWith("op:") && r.val).map((r) => r.val as OutboxEntry));
}

// P0-CUP — retry a refused op as a NEW op ATOMICALLY: the replacement is persisted and the original refusal is
// removed in ONE transaction, so the original is dropped only if the replacement is durable. A storage failure
// (unavailable, quota, abort) leaves the original refusal exactly as it was. THROWS on storage failure.
export async function replaceOp(oldOpId: string, args: EnqueueArgs): Promise<OutboxEntry> {
  return backend.tx("readwrite", async (s) => {
    const e = await putNewOp(s, args);
    if (await s.get(opKey(oldOpId))) s.del(opKey(oldOpId));
    return e;
  });
}

// P0-CUP — the server refused an op as SUPERSEDED (a newer accepted write exists for that cell). Kept, flagged
// like a terminal refusal (never replayed) with the authoritative value, so the golfer can keep theirs (retry with
// a fresh basis) or accept the stored value (discard).
export async function markSuperseded(opId: string, serverValue: any, serverRev?: number): Promise<void> {
  await backend.tx("readwrite", async (s) => {
    const e: OutboxEntry = await s.get(opKey(opId)); if (!e) return;
    e.acked = true; e.rejected = "superseded"; e.serverValue = serverValue ?? null; if (serverRev != null) e.serverRev = serverRev;
    s.put(opKey(opId), e);
  });
}

// P0-CUP — every op of one outbox code (all identities), or of every Ryder Cup on this device (code omitted).
// Used by the identity-checking Cup transport and the app-level "unsaved Cup changes" indicator.
export async function entriesFor(code: string): Promise<OutboxEntry[]> { return entries(code); }
export async function cupEntries(): Promise<OutboxEntry[]> {
  return backend.tx("readonly", async (s) => (await s.getAll()).filter((r) => r.key.startsWith("op:") && r.val && isCupCode(r.val.code)).map((r) => r.val as OutboxEntry));
}

// A durable server ACK: drop the op from the outbox — ATOMICALLY (B1-C02).
export async function markAcked(opId: string): Promise<void> {
  await backend.tx("readwrite", async (s) => { if (await s.get(opKey(opId))) s.del(opKey(opId)); });
}

// A server CONFLICT (terminal): keep the op as acked+conflict for a recovery path — ATOMICALLY. Never drop
// it as a plain ack (that would lose the golfer's rejected value).
export async function markConflict(opId: string, serverRev: number, serverValue?: any): Promise<void> {
  await backend.tx("readwrite", async (s) => {
    const e: OutboxEntry = await s.get(opKey(opId)); if (!e) return;
    e.acked = true; e.conflict = true; e.serverRev = serverRev; e.serverValue = serverValue;
    s.put(opKey(opId), e);
  });
}

// Obligation 3 — a TERMINAL server rejection (forbidden, bad-strokes, opid-mismatch, wrong-round/env): the op
// can never succeed, so stop replaying it (acked) but KEEP it, flagged, so the UI surfaces it for the golfer to
// discard. Never silently dropped (that would hide a lost score) and never left perpetually "Saving".
export async function markRejected(opId: string, error: string): Promise<void> {
  await backend.tx("readwrite", async (s) => {
    const e: OutboxEntry = await s.get(opKey(opId)); if (!e) return;
    e.acked = true; e.rejected = error || "rejected";
    s.put(opKey(opId), e);
  });
}

async function entries(code: string): Promise<OutboxEntry[]> {
  return backend.tx("readonly", async (s) => (await s.getAll()).filter((r) => r.key.startsWith("op:") && r.val && r.val.code === code).map((r) => r.val as OutboxEntry));
}

// Unacknowledged ops to REPLAY, ordered, SCOPED to the authorization identity (B1-C06 — authId is required;
// no empty wildcard). An op made under a different account/player is never returned here.
// `scope` picks what is returned: score changes (the default: every score-facing caller), side-game picks, or both
// (the replay, which sends everything this identity holds, oldest first).
export async function pending(code: string, authId: string, scope: OpScope = "scores"): Promise<OutboxEntry[]> {
  if (!authId) return [];
  return (await entries(code)).filter((e) => !e.acked && e.authId === authId && inScope(e, scope)).sort((a, b) => a.savedAt - b.savedAt || a.seq - b.seq);
}

// What the replay sends, in order. A change queued by an EARLIER build carries its own seat's number; if another seat of
// this phone has written the cell too, that number says nothing about which came last, and the newer change may already be
// delivered and gone from here. Such a change goes with the lowest number, newest first: it still fills a cell nobody has
// written, and otherwise it is put up for review. It can never replace a newer score. Cells keep the order they were entered
// in (putts are checked against the score they belong to). Nothing stored is altered.
export async function toSend(code: string, authId: string): Promise<OutboxEntry[]> {
  const list = await pending(code, authId, "all");
  if (!list.some((e) => !e.across)) return list;
  const metas = await backend.tx("readonly", async (s) => (await s.getAll()).map((r) => r.key).filter((k) => k.startsWith("cell:")));
  const unsure = (e: OutboxEntry) => { if (e.across) return false; const ck = cellKeyFor(e.kind, e.player, e.hole, e.key, e.group), own = cellMetaKey(e.code, e.env, e.authId, e.scorer, ck);
    return metas.some((k) => k !== own && k.startsWith(`cell:${e.code}:${e.env}:`) && k.endsWith(`:${e.scorer}:${ck}`)); };
  const cellOf = (e: OutboxEntry) => cellKeyFor(e.kind, e.player, e.hole, e.key, e.group), doubt = list.filter(unsure), done = new Set<string>();
  return list.flatMap((e) => {
    if (!doubt.includes(e)) return [e];
    const c = cellOf(e); if (done.has(c)) return []; done.add(c);
    return doubt.filter((x) => cellOf(x) === c).reverse().map((x) => ({ ...x, seq: 0 }));
  });
}

// Unresolved conflicts for this round AND identity (B1-C06 — authorization-scoped, for the recovery UI).
export async function conflicts(code: string, authId: string): Promise<OutboxEntry[]> {
  if (!authId) return [];
  return (await entries(code)).filter((e) => !isPick(e) && e.conflict && e.serverRev != null && e.authId === authId);
}

export async function pendingCount(code: string, authId: string): Promise<number> {
  return (await pending(code, authId)).length;
}

// Correction 1 — every (round, identity) that still has UN-SENT ops (not acked, not a conflict awaiting the
// golfer, not terminally rejected). Used by the app-level reconciler to flush a round's durable outbox to the
// authoritative GolfRound after the golfer has left/finished it, WITHOUT reopening it manually. Conflicts and
// rejections are excluded here (they need the golfer and are surfaced in History/Stats, never auto-promoted).
// `unavailableAt` is set when the round last answered that it cannot take changes (gone, closed): the caller asks such a
// round again only now and then.
export async function pendingRoundCodes(): Promise<{ code: string; authId: string; unavailableAt?: number }[]> {
  return backend.tx("readonly", async (s) => {
    const seen = new Set<string>(); const out: { code: string; authId: string; unavailableAt?: number }[] = [];
    for (const r of await s.getAll()) {
      const e = r.val as OutboxEntry;
      // A1 — Ryder Cup ops replay over the CupEvent socket (lib/cupOps), never through a GolfRound worker.
      if (r.key.startsWith("op:") && e && !e.acked && !e.conflict && !e.rejected && e.code && e.authId && !isCupCode(e.code)) {
        const k = e.code + "|" + e.authId;
        if (!seen.has(k)) { seen.add(k); out.push({ code: String(e.code), authId: String(e.authId), ...(e.unavailable ? { unavailableAt: Number(e.unavailableAt) || 0 } : {}) }); }
      }
    }
    return out;
  });
}

// Correction 1 (completion-integrity hardening) — every round code that is NOT fully SETTLED for ANY identity:
// it still has an un-sent op, OR an UNRESOLVED CONFLICT, OR a terminally REJECTED op. Unlike pendingRoundCodes
// (un-sent only, which drives the auto-reconciler), this is the stricter gate for statistical eligibility and
// "confirmed" promotion: an unresolved conflict or a rejected score is NOT authoritative, so the round must not
// count in stats/handicap or be treated as confirmed until the golfer resolves it.
// Side-game picks are left out (they are not scores) unless `withPicks`: the app-update check asks for them, so a
// reload never drops a pick held only in memory.
export async function unsettledRoundCodes(withPicks = false): Promise<string[]> {
  return backend.tx("readonly", async (s) => {
    const codes = new Set<string>();
    for (const r of await s.getAll()) {
      const e = r.val as OutboxEntry;
      if (r.key.startsWith("op:") && e && e.code && (withPicks || !isPick(e)) && (!e.acked || e.conflict || e.rejected != null)) codes.add(String(e.code));
    }
    return [...codes];
  });
}

// Terminally-rejected ops for this round AND identity (Obligation 3 — surfaced for discard; never replayed).
export async function rejections(code: string, authId: string): Promise<OutboxEntry[]> {
  if (!authId) return [];
  return (await entries(code)).filter((e) => !isPick(e) && e.rejected != null && e.authId === authId);
}
// Discard a terminally-rejected op (the golfer acknowledged it can't be saved).
export async function discardRejected(opId: string): Promise<void> {
  try { await backend.tx("readwrite", async (s) => { s.del(opKey(opId)); }); } catch { /* */ }
}

// Resolve a conflict: the golfer accepted the authoritative value — drop the losing op.
export async function resolveConflict(opId: string): Promise<void> {
  try { await backend.tx("readwrite", async (s) => { s.del(opKey(opId)); }); } catch { /* */ }
}

// CUP3 — read ONE op (all identities) straight from storage, so a retry/discard re-validates the op as it is stored,
// never a UI copy captured earlier. THROWS on storage failure.
export async function getOp(opId: string): Promise<OutboxEntry | null> {
  return backend.tx("readonly", async (s) => ((await s.get(opKey(opId))) as OutboxEntry) || null);
}
// CUP3 — delete one op; THROWS on storage failure (unlike discardRejected, so the caller can keep a deletion intent).
export async function deleteOp(opId: string): Promise<void> {
  await backend.tx("readwrite", async (s) => { s.del(opKey(opId)); });
}
// CUP3 — put a refused op back in the queue (an "upgrade-required" refusal, once the updated app is running): it is
// replayed WITH its recorded basis through the server's revision gate. THROWS on storage failure.
export async function requeueOp(opId: string): Promise<boolean> {
  return backend.tx("readwrite", async (s) => {
    const e: OutboxEntry = await s.get(opKey(opId)); if (!e) return false;
    delete e.acked; delete e.rejected; delete e.serverValue; delete e.serverRev;
    s.put(opKey(opId), e);
    return true;
  });
}
