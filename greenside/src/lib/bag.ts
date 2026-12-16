// B5 — My Bag: the golfer's clubs and their typical carry distances, used to suggest a club on the hole
// view. Mirrors courses.ts exactly: identity-scoped localStorage, a debounced pusher injected by account.ts
// (so this file stays account-free and reuses the ONE preference-sync architecture — no parallel system).
// Distances are ALWAYS golfer-entered; nothing here fabricates a distance or overwrites one silently.

export type ClubType = "driver" | "wood" | "hybrid" | "iron" | "wedge" | "putter" | "custom";

export interface Club {
  id: string;
  type: ClubType;
  name: string;            // e.g. "7 iron", "Pitching wedge", "3 wood"
  loft?: number | null;    // for wedges / custom (degrees)
  brand?: string;
  model?: string;
  carry?: number | null;   // golfer-entered typical CARRY distance (the number recommendations use)
  total?: number | null;   // optional golfer-entered typical TOTAL distance
  order: number;           // display/sort order (longest→shortest by convention)
  updatedAt: number;       // last change (ms) — for concurrent-device merge
  removedAt?: number;      // tombstone (ms) — a removed club is kept as a tombstone so a stale device can't resurrect it
}

function currentAcctId(): string | null {
  try { return JSON.parse(localStorage.getItem("gs:account") || "null")?.id || null; } catch { return null; }
}
const GUEST_KEY = "gs:bag";
function keyFor(acctId: string | null): string { return acctId ? `gs:bag:${acctId}` : GUEST_KEY; }
function readFrom(key: string): Club[] {
  try { const a = JSON.parse(localStorage.getItem(key) || "[]"); return Array.isArray(a) ? a : []; } catch { return []; }
}
function writeTo(key: string, list: Club[]) {
  try { localStorage.setItem(key, JSON.stringify(list.slice(0, 60))); } catch { /* quota — best-effort */ }
  notifyBagChange();
}

// Reactive subscription — lets mounted components (the shared hole experience) re-read the bag the instant it
// changes in THIS document (a bag edit, a club removal, a sync merge), without waiting for a refocus or a
// cross-tab storage event. Account switches also notify (account.ts calls notifyBagChange), because the
// effective bag is account-scoped. This is the same-document reactive source the cross-screen sync needs.
const _bagSubs = new Set<() => void>();
export function subscribeBag(fn: () => void): () => void { _bagSubs.add(fn); return () => { _bagSubs.delete(fn); }; }
export function notifyBagChange(): void { _bagSubs.forEach((f) => { try { f(); } catch { /* subscriber threw; ignore */ } }); }
function readAll(): Club[] { return readFrom(keyFor(currentAcctId())); }   // includes tombstones
function write(list: Club[]) {
  writeTo(keyFor(currentAcctId()), list);
  if (currentAcctId()) scheduleAccountPush();
}

// Injected by account.ts (avoids an import cycle; same pattern as courses).
let _pusher: ((bag: Club[]) => void) | null = null;
export function setBagPusher(fn: (bag: Club[]) => void) { _pusher = fn; }
let _pushT: ReturnType<typeof setTimeout> | null = null;
function scheduleAccountPush() {
  if (!_pusher) return;
  if (_pushT) clearTimeout(_pushT);
  _pushT = setTimeout(() => { _pushT = null; const id = currentAcctId(); if (id && _pusher) _pusher(readFrom(keyFor(id))); }, 1200);
}

const alive = (c: Club) => !c.removedAt || (c.updatedAt || 0) > c.removedAt;

// Per-club merge: for each id keep the most-recently-touched record (max of updatedAt/removedAt), so a
// device that removed a club is never overridden by a stale device that still has it — and a genuine
// re-add (updatedAt newer than the tombstone) wins. Tombstones are retained (bounded) for convergence.
export function mergeBags(a: Club[], b: Club[]): Club[] {
  const by = new Map<string, Club>();
  for (const c of [...a, ...b]) {
    if (!c || !c.id) continue;
    const prev = by.get(c.id);
    if (!prev) { by.set(c.id, { ...c }); continue; }
    const pt = Math.max(prev.updatedAt || 0, prev.removedAt || 0);
    const ct = Math.max(c.updatedAt || 0, c.removedAt || 0);
    by.set(c.id, ct >= pt ? { ...prev, ...c } : { ...c, ...prev });
  }
  return [...by.values()].sort((x, y) => (x.order || 0) - (y.order || 0)).slice(0, 60);
}

// Merge the account's stored bag into the local account bucket. Called from syncDown. No-op for guests.
export function applyRemoteBag(remote: any[]): void {
  const id = currentAcctId(); if (!id || !Array.isArray(remote)) return;
  const key = keyFor(id);
  writeTo(key, mergeBags(readFrom(key), remote.filter((c) => c && c.id && c.name)));
}

// EXPLICIT guest→account migration (consent-based, mirrors courses). Lists guest clubs not already on the
// account so the UI can ask once before folding a guest bag into this account.
export function guestBagCandidates(): Club[] {
  const id = currentAcctId(); if (!id) return [];
  const have = new Set(readFrom(keyFor(id)).map((c) => c.id));
  return readFrom(GUEST_KEY).filter((c) => c && c.id && c.name && alive(c) && !have.has(c.id));
}
export function confirmGuestBagMigration(): void {
  const id = currentAcctId(); if (!id) return;
  const guest = readFrom(GUEST_KEY); if (!guest.length) return;
  writeTo(keyFor(id), mergeBags(readFrom(keyFor(id)), guest));
  writeTo(GUEST_KEY, []);
  scheduleAccountPush();
}
export function dismissGuestBagMigration(): void { writeTo(GUEST_KEY, []); }

// ---- CRUD (display hides tombstones) ------------------------------------------------------------------
export function getBag(): Club[] { return readAll().filter(alive).sort((a, b) => (a.order || 0) - (b.order || 0)); }
export function hasBag(): boolean { return getBag().some((c) => c.type !== "putter"); }

function uid(): string { return "c" + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3); }

export function addClub(c: Omit<Club, "id" | "order" | "updatedAt"> & { id?: string; order?: number }): Club {
  const list = readAll();
  const maxOrder = list.reduce((m, x) => Math.max(m, x.order || 0), 0);
  const club: Club = { id: c.id || uid(), type: c.type, name: c.name, loft: c.loft ?? null, brand: c.brand, model: c.model,
    carry: c.carry ?? null, total: c.total ?? null, order: c.order ?? maxOrder + 1, updatedAt: Date.now() };
  write([...list, club]);
  return club;
}
export function updateClub(id: string, patch: Partial<Club>): void {
  const list = readAll(); const i = list.findIndex((x) => x.id === id); if (i < 0) return;
  list[i] = { ...list[i], ...patch, id, updatedAt: Date.now(), removedAt: undefined };
  write(list);
}
export function removeClub(id: string): void {
  const list = readAll(); const i = list.findIndex((x) => x.id === id); if (i < 0) return;
  list[i] = { ...list[i], removedAt: Date.now() };   // tombstone, not a hard delete (convergence)
  write(list);
}
// Persist a new order (array of ids, longest→shortest). Bumps updatedAt so the order syncs.
export function reorderClubs(idsInOrder: string[]): void {
  const list = readAll(); const now = Date.now();
  const pos = new Map(idsInOrder.map((id, i) => [id, i]));
  for (const c of list) { const p = pos.get(c.id); if (p != null && c.order !== p) { c.order = p; c.updatedAt = now; } }
  write(list);
}
