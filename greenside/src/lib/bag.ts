// B5 — My Bag: the golfer's clubs and their typical carry distances, used to suggest a club on the hole
// view. Mirrors courses.ts exactly: identity-scoped localStorage, a debounced pusher injected by account.ts
// (so this file stays account-free and reuses the ONE preference-sync architecture — no parallel system).
// Distances are the golfer's own, or a starter estimate from their own 7 iron marked `carryEst`; a distance they entered
// is never overwritten.

import { STANDARD_SET, carryOf, loftRatio, usualLoft } from "./caddie";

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
  carryEst?: boolean;      // P13: `carry` is a starter estimate (from the golfer's 7 iron), not a distance they entered
  fromShots?: boolean;     // P16-B: `total` is where their own tracked shots finish, taken by their own tap. It says nothing about `carry`
  kept?: number;           // P16-B: the tracked distance they looked at and chose not to use
  order: number;           // display/sort order (longest→shortest by convention)
  orderAt?: number;        // when `order` last changed (ms) — the ORDER's own merge clock (see mergeBags)
  updatedAt: number;       // last CONTENT change (ms) — for concurrent-device merge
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

// Per-club merge, field-group aware:
//   • CONTENT (name/type/brand/model/loft/carry/total + updatedAt) comes from the record with the newer
//     updatedAt (ties: the incoming copy), exactly as before.
//   • ORDER comes from the record with the newer orderAt (falling back to updatedAt for records written before
//     orderAt existed), so a reorder on one device converges everywhere without touching content clocks.
//   • removedAt is the MAX seen on either side; a club is alive only if its content clock is newer than that
//     tombstone. So a device that removed a club is never overridden by a stale device that still has it (even
//     one that merely REORDERED its stale copy — a reorder bumps orderAt, never updatedAt), while a genuine
//     re-add or edit after the removal (updatedAt newer than the tombstone) wins. Tombstones are retained.
const orderClock = (c: Club) => c.orderAt || c.updatedAt || 0;
export function mergeBags(a: Club[], b: Club[]): Club[] {
  const by = new Map<string, Club>();
  for (const c of [...a, ...b]) {
    if (!c || !c.id) continue;
    const prev = by.get(c.id);
    if (!prev) { by.set(c.id, { ...c }); continue; }
    const content = (c.updatedAt || 0) >= (prev.updatedAt || 0) ? { ...prev, ...c } : { ...c, ...prev };
    const ord = orderClock(c) >= orderClock(prev) ? c : prev;
    const removedAt = Math.max(prev.removedAt || 0, c.removedAt || 0);
    const merged: Club = { ...content, order: ord.order, removedAt: removedAt || undefined };
    if (ord.orderAt) merged.orderAt = ord.orderAt; else delete merged.orderAt;
    if (!merged.removedAt) delete merged.removedAt;
    by.set(c.id, merged);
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
/** P13 — starter estimates: the golfer gives the carry of their 7 iron, and clubs WITHOUT a carry get an estimate from
 *  their loft. A distance the golfer entered is never touched. An empty bag gets a standard set first. */
export function estimateBag(sevenYds: number): number {
  const v = Math.round(Number(sevenYds)); if (!(v >= 40 && v <= 260)) return 0;
  if (!getBag().length) for (const c of STANDARD_SET) addClub({ type: c.type, name: c.name, loft: c.loft, carry: null });
  let n = 0; const list = readAll(), now = Date.now(); const own = list.some((c) => alive(c) && Number(c.carry) > 0 && !c.carryEst);
  list.forEach((c, i) => { if (!alive(c) || c.type === "putter" || c.fromShots || (Number(c.carry) > 0 && !c.carryEst)) return; const loft = usualLoft(c); if (loft == null) return; const seven = c.type === "iron" && /\b7/.test(c.name); list[i] = { ...c, carry: Math.round(v * loftRatio(loft)), carryEst: !(seven && !own) || undefined, updatedAt: now }; n++; });
  if (n) write(list); return n;
}
/** P16-B — "Use 152": the golfer takes the distance their shots with this club show. GPS measured where the ball FINISHED, so
 *  that is the total and nothing else. A carry they entered stays as it is; without one, the carry is worked out from the total
 *  (`rollShare`, the caddie's own share) and marked as an estimate, never as a carry anyone measured. */
export function trackedFields(c: Pick<Club, "type" | "name" | "loft" | "carry" | "carryEst">, end: number): Pick<Club, "total" | "carry" | "carryEst" | "fromShots" | "kept"> {
  const total = Math.round(end), own = Number(c.carry) > 0 && !c.carryEst; return { total, carry: own ? c.carry : carryOf(c, total), carryEst: own ? undefined : true, fromShots: true, kept: undefined };
}
export function takeTracked(id: string, end: number): void { const c = readAll().find((x) => x.id === id); if (c) updateClub(id, trackedFields(c, end)); }
export function keepMine(id: string, end: number): void { updateClub(id, { kept: Math.round(end) }); }
export function removeClub(id: string): void {
  const list = readAll(); const i = list.findIndex((x) => x.id === id); if (i < 0) return;
  list[i] = { ...list[i], removedAt: Date.now() };   // tombstone, not a hard delete (convergence)
  write(list);
}
// Persist a new order (array of ids, longest→shortest). Stamps each moved club's ORDER clock (orderAt) so the
// new order syncs and wins the merge. Deliberately does NOT bump updatedAt (the content/tombstone clock): a
// reorder on a stale device must never resurrect a club removed on another device (see mergeBags).
export function reorderClubs(idsInOrder: string[]): void {
  const list = readAll(); const now = Date.now();
  const pos = new Map(idsInOrder.map((id, i) => [id, i]));
  let changed = false;
  for (const c of list) { const p = pos.get(c.id); if (p != null && c.order !== p) { c.order = p; c.orderAt = now; changed = true; } }
  if (changed) write(list);
}

// ---- Input validation (shared by the add AND edit form — one form, one rule set) ------------------------
// Distances are validated in YARDS (the stored unit) after unit conversion, so the limits are identical
// whichever unit the golfer enters in.
export const CLUB_LIMITS = { nameMax: 40, textMax: 40, loftMin: 0, loftMax: 90, carryMaxYds: 400, totalMaxYds: 450 };
export interface ClubDraft { name: string; type: ClubType; brand: string; model: string; loft: string; carry: string; total: string; }
export type ClubErrors = Partial<Record<keyof ClubDraft, string>>;
const CLUB_TYPES: ClubType[] = ["driver", "wood", "hybrid", "iron", "wedge", "putter", "custom"];
// Parse an entered distance (in `unit`) to whole yards. "" -> null (optional). NaN for invalid input.
export function parseDistanceToYards(s: string, unit: "yd" | "m"): number | null {
  const t = String(s ?? "").trim(); if (!t) return null;
  if (!/^\d+(\.\d+)?$/.test(t)) return NaN;
  const n = parseFloat(t); return Math.round(unit === "m" ? n / 0.9144 : n);
}
export function validateClubDraft(d: ClubDraft, unit: "yd" | "m"): { ok: boolean; errors: ClubErrors; value?: Omit<Club, "id" | "order" | "updatedAt"> } {
  const e: ClubErrors = {};
  const name = String(d.name ?? "").trim().replace(/\s+/g, " ");
  if (!name) e.name = "Enter a club name.";
  else if (name.length > CLUB_LIMITS.nameMax) e.name = `Keep the name to ${CLUB_LIMITS.nameMax} characters.`;
  if (!CLUB_TYPES.includes(d.type)) e.type = "Choose a club type.";
  const brand = String(d.brand ?? "").trim(), model = String(d.model ?? "").trim();
  if (brand.length > CLUB_LIMITS.textMax) e.brand = `Keep the manufacturer to ${CLUB_LIMITS.textMax} characters.`;
  if (model.length > CLUB_LIMITS.textMax) e.model = `Keep the model to ${CLUB_LIMITS.textMax} characters.`;
  let loft: number | null = null;
  const lt = String(d.loft ?? "").trim();
  if (lt) {
    const n = /^\d+(\.\d+)?$/.test(lt) ? parseFloat(lt) : NaN;
    if (!Number.isFinite(n) || n < CLUB_LIMITS.loftMin || n > CLUB_LIMITS.loftMax) e.loft = `Loft must be between ${CLUB_LIMITS.loftMin} and ${CLUB_LIMITS.loftMax} degrees.`;
    else loft = Math.round(n * 10) / 10;
  }
  const uLabel = unit === "m" ? "m" : "yds";
  const maxIn = (yds: number) => (unit === "m" ? Math.round(yds * 0.9144) : yds);
  const dist = (k: "carry" | "total", maxYds: number, label: string): number | null => {
    const v = parseDistanceToYards(d[k], unit);
    if (v == null) return null;
    if (!Number.isFinite(v) || v <= 0) { e[k] = `${label} must be a positive number.`; return null; }
    if (v > maxYds) { e[k] = `${label} looks too long — ${maxIn(maxYds)} ${uLabel} max.`; return null; }
    return v;
  };
  const carry = dist("carry", CLUB_LIMITS.carryMaxYds, "Carry");
  const total = dist("total", CLUB_LIMITS.totalMaxYds, "Total");
  const ok = Object.keys(e).length === 0;
  return { ok, errors: e, value: ok ? { name, type: d.type, brand: brand || undefined, model: model || undefined, loft, carry, total } : undefined };
}
