// A course found by name on OpenStreetMap (c) OpenStreetMap contributors, ODbL. Pure: the requests are made in worker/index.ts.
//
// A card is built only from what mappers wrote on the holes themselves (number, par, stroke index), and only when it is whole and cannot be read
// two ways. Nothing is measured, estimated or filled in: yardages stay unknown. Anything less gives no card, and the golfer is asked to scan it.
import { validLatLng } from "./geoValid";
import { tidyCourseName } from "../src/lib/courseAlias";
import { validateSiRow } from "./providerCards";

export const OSM_ID = /^osm_([wr])(\d{1,12})$/;
export interface OsmHit { id: string; name: string; where: string; lat: number; lng: number; saved: false; source: "osm" }

/** "Janesville, WI", "Exeter, ON", "St Andrews, United Kingdom": the way the card services write a place. */
export function osmWhere(a: any): string {
  const town = a?.city || a?.town || a?.village || a?.municipality || a?.hamlet || a?.county || "", iso = /^(US|CA|AU)-([A-Z]{2,3})$/.exec(String(a?.["ISO3166-2-lvl4"] || ""));
  return [town, iso ? iso[2] : a?.country].filter(Boolean).join(", ").slice(0, 80);
}
/** One place from the name service as a listing; null when it is not a golf course with a name, an outline and a position. */
export function osmHit(p: any): OsmHit | null {
  const kind = ({ way: "w", relation: "r" } as Record<string, string>)[p?.osm_type], at = validLatLng(p?.lat, p?.lon), name = tidyCourseName(String(p?.name || p?.namedetails?.name || "").trim()).slice(0, 120);
  if (!kind || !at || !name || p.type !== "golf_course" || !/^\d{1,12}$/.test(String(p.osm_id))) return null;
  return { id: `osm_${kind}${p.osm_id}`, name, where: osmWhere(p.address), lat: at.lat, lng: at.lng, saved: false, source: "osm" };
}
/** What to ask the name service, in order: the words as typed, then the name with "golf course", which it understands as the kind of place to look for
 *  (a course is often on the map under another ending: Golf Links, Golf Club, Country Club). */
export function osmQueries(q: string): string[] {
  const t = q.replace(/\s+/g, " ").trim().slice(0, 80), core = t.replace(/( (golf|country|club|course|links|resort|g\.?c\.?|c\.?c\.?|&|and))+$/i, "");
  return [...new Set([t, `${core} golf course`])];
}

const inRing = (x: number, y: number, r: any[]): boolean => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
/** Inside the course's own outline (GeoJSON, [lng, lat]). */
export function inOutline(g: any, lat: number, lng: number): boolean {
  const polys = g?.type === "Polygon" ? [g.coordinates] : g?.type === "MultiPolygon" ? g.coordinates : [];
  return Array.isArray(polys) && polys.some((p: any) => Array.isArray(p?.[0]) && inRing(lng, lat, p[0]));
}

/** The square that holds the whole outline: its middle and half its side in metres. The holes are always asked for all of it: part of a course is
 *  never read as a shorter one. null = no outline, or one too big to be a course. */
export function outlineBox(g: any): { lat: number; lng: number; half: number } | null {
  const pts: any[] = (g?.type === "Polygon" ? [g.coordinates] : g?.type === "MultiPolygon" ? g.coordinates : []).flatMap((p: any) => p?.[0] || []); if (pts.length < 3) return null;
  let s = 90, n = -90, w = 180, e = -180; for (const [x, y] of pts) { s = Math.min(s, y); n = Math.max(n, y); w = Math.min(w, x); e = Math.max(e, x); }
  const lat = (s + n) / 2, lng = (w + e) / 2, half = Math.ceil(Math.max(((n - s) / 2) * 111320, ((e - w) / 2) * 111320 * Math.cos((lat * Math.PI) / 180))) + 60;
  return Number.isFinite(half) && half <= 5000 ? { lat, lng, half } : null;
}

export type OsmCard = { ok: true; holes: { num: number; par: number; yards: number; si: number }[] } | { ok: false; reason: "no-holes" | "several-courses" | "incomplete" };
/** The card on the holes inside the outline: every number 1 to 9 or 1 to 18 exactly once, a par for each, and a stroke index row that is a true 1 to N. */
export function osmCard(outline: any, elements: any[]): OsmCard {
  const hs = (elements || []).filter((e) => { if (e?.type !== "way" || e.tags?.golf !== "hole" || !Array.isArray(e.geometry) || !e.geometry.length) return false; const m = e.geometry[Math.floor(e.geometry.length / 2)]; return inOutline(outline, Number(m?.lat), Number(m?.lon)); });
  if (!hs.length) return { ok: false, reason: "no-holes" };
  if (new Set(hs.map((h) => String(h.tags["golf:course:name"] || "").trim().toLowerCase())).size > 1) return { ok: false, reason: "several-courses" };
  const whole = (v: any) => (/^\d{1,2}$/.test(String(v ?? "").trim()) ? Number(v) : 0);
  const holes = hs.map((h) => ({ num: whole(h.tags.ref), par: whole(h.tags.par), yards: 0, si: whole(h.tags.handicap) })).sort((a, b) => a.num - b.num), n = holes.length;
  if (new Set(holes.map((h) => h.num)).size !== n) return { ok: false, reason: "several-courses" };
  if ((n !== 9 && n !== 18) || holes.some((h, i) => h.num !== i + 1 || h.par < 3 || h.par > 6) || !validateSiRow(holes)) return { ok: false, reason: "incomplete" };
  return { ok: true, holes };
}
