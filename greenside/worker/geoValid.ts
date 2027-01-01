// P10-F — one coordinate check for every course-resolution path. Number(null) === 0 and Number("") === 0, so a
// missing coordinate must never pass as "supplied". (0,0) is open ocean: never a golf course. Returns null when
// the pair isn't a real location, so callers fall back (catalog -> geocode -> scoring without a map).
export function validLatLng(lat: unknown, lng: unknown): { lat: number; lng: number } | null {
  const bad = (v: unknown) => v == null || v === "" || typeof v === "boolean" || (typeof v === "object");
  if (bad(lat) || bad(lng)) return null;
  const a = Number(lat), o = Number(lng);
  if (!Number.isFinite(a) || !Number.isFinite(o) || Math.abs(a) > 90 || Math.abs(o) > 180) return null;
  if (Math.abs(a) < 1e-6 && Math.abs(o) < 1e-6) return null;
  return { lat: a, lng: o };
}
// Great-circle distance in km (for "is this stored location plausibly the same course?").
export function kmBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const r = (d: number) => (d * Math.PI) / 180, R = 6371;
  const dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
