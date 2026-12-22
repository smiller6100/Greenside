// B3 — the golfer's own courses: the ones they've picked/played (recent) and the ones they've starred
// (favorites). Device-local (localStorage), mirroring how recent players are remembered; surfaced at the
// point of course selection so a returning golfer re-picks a course in one tap instead of searching again.
// This never fabricates a course — entries are only the real courses the golfer has actually chosen.

import { sameCourseListing } from "./courseAlias"; // P11
export interface SavedCourse {
  id: string;            // catalog id, or "name::where" for an unsaved/scanned course
  name: string;
  where?: string;
  lat?: number | null;
  lng?: number | null;
  fav?: boolean;         // starred by the golfer
  favAt?: number;        // when fav was last CHANGED (ms) — so a removal isn't resurrected by a stale device
  played?: number;       // last-played/last-picked timestamp (ms)
}

// Identity-scoped storage so one golfer's courses never leak into another account on a shared device:
// signed-in golfers use a per-account bucket, guests use the shared guest bucket. Read gs:account directly
// (not via account.ts) to avoid an import cycle (account.ts imports from here).
function currentAcctId(): string | null {
  try { return JSON.parse(localStorage.getItem("gs:account") || "null")?.id || null; } catch { return null; }
}
const GUEST_KEY = "gs:courses";                               // legacy/guest bucket (kept for guest + migration)
function keyFor(acctId: string | null): string { return acctId ? `gs:courses:${acctId}` : GUEST_KEY; }

function readFrom(key: string): SavedCourse[] {
  try { const a = JSON.parse(localStorage.getItem(key) || "[]"); return Array.isArray(a) ? a : []; } catch { return []; }
}
function writeTo(key: string, list: SavedCourse[]) {
  try { localStorage.setItem(key, JSON.stringify(list.slice(0, 80))); } catch { /* quota — best-effort */ }
}
function read(): SavedCourse[] { return readFrom(keyFor(currentAcctId())); }
function write(list: SavedCourse[]) {
  writeTo(keyFor(currentAcctId()), list);
  if (currentAcctId()) scheduleAccountPush();                 // signed in → propagate to the account (debounced)
}

// ---- Account sync (B3) ---------------------------------------------------------------------------------
// courses.ts stays free of account.ts; the actual PUT is injected by account.ts to avoid an import cycle.
let _pusher: ((courses: SavedCourse[]) => void) | null = null;
export function setCoursePusher(fn: (courses: SavedCourse[]) => void) { _pusher = fn; }
let _pushT: ReturnType<typeof setTimeout> | null = null;
function scheduleAccountPush() {
  if (!_pusher) return;
  if (_pushT) clearTimeout(_pushT);
  _pushT = setTimeout(() => { _pushT = null; const id = currentAcctId(); if (id && _pusher) _pusher(readFrom(keyFor(id))); }, 1200);
}

function mergeLists(a: SavedCourse[], b: SavedCourse[]): SavedCourse[] {
  const by = new Map<string, SavedCourse>();
  for (const c of [...a, ...b]) {
    if (!c || !c.name) continue;
    const k = courseKey(c); const prev = by.get(k);
    if (!prev) { by.set(k, { ...c }); continue; }
    // VERSIONED fav reconciliation: the more-recently-CHANGED fav state wins (by favAt), so a device that
    // removed a favorite is never overridden by a stale device that still has fav:true — and vice versa. Only
    // on an equal/absent timestamp do we fall back to OR. `played` only moves forward, so max() is safe.
    const pa = prev.favAt || 0, ca = c.favAt || 0;
    const fav = ca > pa ? !!c.fav : ca < pa ? !!prev.fav : !!(prev.fav || c.fav);
    by.set(k, { ...prev, ...c, fav, favAt: Math.max(pa, ca), played: Math.max(prev.played || 0, c.played || 0),
      where: c.where || prev.where, lat: c.lat ?? prev.lat ?? null, lng: c.lng ?? prev.lng ?? null });
  }
  return [...by.values()].sort((x, y) => (y.played || 0) - (x.played || 0)).slice(0, 80);
}

// Merge the account's stored courses into the local account bucket (account is authoritative on conflict
// for fav/played via max). Called from syncDown. No-op for guests.
export function applyRemoteCourses(remote: any[]): void {
  const id = currentAcctId(); if (!id || !Array.isArray(remote)) return;
  const key = keyFor(id);
  writeTo(key, mergeLists(readFrom(key), remote.filter((c) => c && c.name)));
}

// EXPLICIT guest→account migration (consent-based — never automatic on sign-in). guestCourseCandidates lists
// the guest-bucket courses the signed-in golfer has NOT already got on their account, so the UI can ask once
// before folding another session's courses into this account.
export function guestCourseCandidates(): SavedCourse[] {
  const id = currentAcctId(); if (!id) return [];
  const have = new Set(readFrom(keyFor(id)).map((c) => courseKey(c)));
  return readFrom(GUEST_KEY).filter((c) => c && c.name && !have.has(courseKey(c)));
}
// Fold the guest bucket into the account bucket and push — only when the golfer has confirmed. The guest
// bucket is then cleared so the prompt doesn't reappear and the courses don't leak to the next signed-in user.
export function confirmGuestCourseMigration(): void {
  const id = currentAcctId(); if (!id) return;
  const guest = readFrom(GUEST_KEY); if (!guest.length) return;
  writeTo(keyFor(id), mergeLists(readFrom(keyFor(id)), guest));
  writeTo(GUEST_KEY, []);
  scheduleAccountPush();
}
// The golfer declined — forget the guest courses so we never ask again or leak them to this account.
export function dismissGuestCourseMigration(): void { writeTo(GUEST_KEY, []); }
// A stable key for a course even when it has no catalog id (scanned / unmapped): name + where, lowercased.
export function courseKey(c: { id?: string | null; name?: string; where?: string }): string {
  if (c.id) return String(c.id);
  return `${(c.name || "").trim().toLowerCase()}::${(c.where || "").trim().toLowerCase()}`;
}

export function getCourses(): SavedCourse[] { return read(); }

// Record that the golfer picked/played a course. Keeps the favorite flag; bumps the last-played time.
export function recordCourse(c: { id?: string | null; name?: string; where?: string; lat?: number | null; lng?: number | null }, opts?: { played?: boolean }): void {
  const name = (c.name || "").trim();
  if (!name) return;
  const k = courseKey(c);
  const list = read();
  const i = list.findIndex((x) => courseKey(x) === k);
  const base: SavedCourse = i >= 0 ? list[i] : { id: k, name, where: c.where || "" };
  const next: SavedCourse = {
    ...base,
    id: base.id || k, name, where: c.where ?? base.where,
    lat: c.lat ?? base.lat ?? null, lng: c.lng ?? base.lng ?? null,
    played: opts?.played ? Date.now() : (base.played || Date.now()),
  };
  const rest = list.filter((x) => courseKey(x) !== k);
  write([next, ...rest]);
}

export function isFavorite(c: { id?: string | null; name?: string; where?: string }): boolean {
  const k = courseKey(c); return read().some((x) => courseKey(x) === k && !!x.fav);
}

// Toggle a star. Favoriting a course the golfer hasn't formally "played" still records it so it can be shown.
export function toggleFavorite(c: { id?: string | null; name?: string; where?: string; lat?: number | null; lng?: number | null }): boolean {
  const name = (c.name || "").trim(); if (!name) return false;
  const k = courseKey(c); const list = read(); const i = list.findIndex((x) => courseKey(x) === k);
  let fav: boolean; const now = Date.now();
  if (i >= 0) { fav = !list[i].fav; list[i] = { ...list[i], fav, favAt: now, name, where: c.where ?? list[i].where }; }
  else { fav = true; list.unshift({ id: k, name, where: c.where || "", lat: c.lat ?? null, lng: c.lng ?? null, fav: true, favAt: now }); }
  write(list); return fav;
}

export function favorites(): SavedCourse[] {
  return read().filter((x) => x.fav).sort((a, b) => (b.played || 0) - (a.played || 0));
}
// Recently picked/played courses that are NOT favorites (favorites are shown in their own section).
export function recentsNonFav(limit = 5): SavedCourse[] {
  return read().filter((x) => !x.fav && x.played).sort((a, b) => (b.played || 0) - (a.played || 0)).slice(0, limit);
}

// P11 — "Recently searched": the golfer's unique recent courses, newest first. Favorites are no longer shown in the
// picker (owner preference), but a starred course stays in this list and its stored flag is kept untouched.
// Two remembered listings of the same physical course (alias spellings, e.g. "Legends of" / "Legend At") show once.
export function recentlySearched(limit = 6): SavedCourse[] {
  const seen: SavedCourse[] = [];
  const sorted = read().filter((x) => x.played || x.fav).sort((a, b) => (b.played || b.favAt || 0) - (a.played || a.favAt || 0));
  for (const c of sorted) { if (!seen.some((x) => sameCourseListing(x, c))) seen.push(c); if (seen.length >= limit) break; }
  return seen;
}
