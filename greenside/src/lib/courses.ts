// B3 — the golfer's own courses: the ones they've picked/played (recent) and the ones they've starred
// (favorites). Device-local (localStorage), mirroring how recent players are remembered; surfaced at the
// point of course selection so a returning golfer re-picks a course in one tap instead of searching again.
// This never fabricates a course — entries are only the real courses the golfer has actually chosen.

export interface SavedCourse {
  id: string;            // catalog id, or "name::where" for an unsaved/scanned course
  name: string;
  where?: string;
  lat?: number | null;
  lng?: number | null;
  fav?: boolean;         // starred by the golfer
  played?: number;       // last-played/last-picked timestamp (ms)
}

const KEY = "gs:courses";

function read(): SavedCourse[] {
  try { const a = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(a) ? a : []; } catch { return []; }
}
function write(list: SavedCourse[]) {
  try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, 60))); } catch { /* quota — best-effort */ }
}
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
  let fav: boolean;
  if (i >= 0) { fav = !list[i].fav; list[i] = { ...list[i], fav, name, where: c.where ?? list[i].where }; }
  else { fav = true; list.unshift({ id: k, name, where: c.where || "", lat: c.lat ?? null, lng: c.lng ?? null, fav: true }); }
  write(list); return fav;
}

export function favorites(): SavedCourse[] {
  return read().filter((x) => x.fav).sort((a, b) => (b.played || 0) - (a.played || 0));
}
// Recently picked/played courses that are NOT favorites (favorites are shown in their own section).
export function recentsNonFav(limit = 5): SavedCourse[] {
  return read().filter((x) => !x.fav && x.played).sort((a, b) => (b.played || 0) - (a.played || 0)).slice(0, limit);
}
