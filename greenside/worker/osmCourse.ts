// A course found by name on OpenStreetMap (c) OpenStreetMap contributors, ODbL. Pure: the requests are made in worker/index.ts.
//
// A card is built only from what mappers wrote on the holes themselves (number, par, stroke index), and only when it is whole and cannot be read
// two ways. Nothing is measured, estimated or filled in: yardages stay unknown.
//
// Nine complete holes do not make a nine-hole course: they can be the half of an eighteen somebody has mapped so far. So a card is kept for every
// golfer only when the map also SAYS how many holes this course has (or its total par) on the course itself, and the holes agree with it. Without that
// the course still opens, with its hole maps and the par and stroke index known so far, as unconfirmed: the golfer's scorecard completes it.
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
/** One place from the name service as a listing; null when it is not a golf course with a name, an outline and a position. `called`: what an administrator
 *  or the club's scorecard calls it, for an outline that has no name on the map. */
export function osmHit(p: any, called = ""): OsmHit | null {
  const kind = ({ way: "w", relation: "r" } as Record<string, string>)[p?.osm_type], at = validLatLng(p?.lat, p?.lon), name = tidyCourseName(String(p?.name || p?.namedetails?.name || called).trim()).slice(0, 120);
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
const polysOf = (g: any): any[] => { const p = g?.type === "Polygon" ? [g.coordinates] : g?.type === "MultiPolygon" ? g.coordinates : []; return Array.isArray(p) ? p.filter((x: any) => Array.isArray(x?.[0])) : []; };
/** Inside the course's own outline (GeoJSON, [lng, lat]): in one of its outer rings and in none of the areas cut out of it. */
export function inOutline(g: any, lat: number, lng: number): boolean {
  return polysOf(g).some((p) => inRing(lng, lat, p[0]) && !p.slice(1).some((r: any) => Array.isArray(r) && inRing(lng, lat, r)));
}

/** The square that holds the whole outline: its middle and half its side in metres. The holes are always asked for all of it: part of a course is
 *  never read as a shorter one. null = no outline, or one too big to be a course. */
export function outlineBox(g: any): { lat: number; lng: number; half: number } | null {
  const pts: any[] = polysOf(g).flatMap((p: any) => p[0]); if (pts.length < 3) return null;
  let s = 90, n = -90, w = 180, e = -180; for (const [x, y] of pts) { s = Math.min(s, y); n = Math.max(n, y); w = Math.min(w, x); e = Math.max(e, x); }
  const lat = (s + n) / 2, lng = (w + e) / 2, half = Math.ceil(Math.max(((n - s) / 2) * 111320, ((e - w) / 2) * 111320 * Math.cos((lat * Math.PI) / 180))) + 60;
  return Number.isFinite(half) && half <= 5000 ? { lat, lng, half } : null;
}

// P12R3 — join the member ways of a multipolygon role into rings. A course boundary is often a relation whose outer
// ring is split over several ways (shared with a road, a fence, a neighbouring landuse); each way alone is not a ring.
// Ways are chained end to end (either direction). A chain that does not close (a member outside the fetched area) is
// kept only when it is long enough to be an outline, and is reported as open.
/** Joins pieces end to end. `least`: how many points a piece that never closes must have to be named at all. */
export function hmStitch(parts: number[][][], least = 8): { ring: number[][]; closed: boolean; n: number }[] {
  const same = (a: number[], b: number[]) => Math.abs(a[0] - b[0]) < 1e-7 && Math.abs(a[1] - b[1]) < 1e-7;
  const segs = parts.filter((g) => Array.isArray(g) && g.length >= 2).map((g) => g.slice()); const out: { ring: number[][]; closed: boolean; n: number }[] = [];
  while (segs.length) {
    let cur = segs.shift() as number[][]; let n = 1, grew = true;
    while (grew && !(cur.length >= 4 && same(cur[0], cur[cur.length - 1]))) {
      grew = false;
      for (let i = 0; i < segs.length; i++) { const g = segs[i]; const end = cur[cur.length - 1], start = cur[0];
        if (same(end, g[0])) cur = cur.concat(g.slice(1)); else if (same(end, g[g.length - 1])) cur = cur.concat(g.slice(0, -1).reverse());
        else if (same(start, g[g.length - 1])) cur = g.slice(0, -1).concat(cur); else if (same(start, g[0])) cur = g.slice(1).reverse().concat(cur); else continue;
        segs.splice(i, 1); n++; grew = true; break; }
    }
    const closed = cur.length >= 4 && same(cur[0], cur[cur.length - 1]);
    if (closed || cur.length >= least) out.push({ ring: cur, closed, n });
  }
  return out;
}

/** A relation whose outer shore is named but was not sent at all: what came may close perfectly and is still not the whole shape, and nobody can say where
 *  the rest lies. `away`: the source itself says that the piece is outside the square that was asked for (osmMapElements), so it is on no hole here. */
export const lostOuter = (e: any): boolean => e?.type === "relation" && Array.isArray(e.members) && e.members.some((m: any) => (m.type == null || m.type === "way") && (m.role === "outer" || !m.role) && !m.away && (Array.isArray(m.geometry) ? m.geometry.filter(Boolean).length : 0) < 2);

/** `piece`: part of the course asked for, so never another course; what it says about itself still counts. */
export interface OsmArea { name: string; outline: any; tags?: any; piece?: boolean }
const low = (v: any) => String(v ?? "").normalize("NFKC").trim().toLowerCase(), closed = (g: any[]) => g.length >= 4 && g[0].lat === g[g.length - 1].lat && g[0].lon === g[g.length - 1].lon;
/** The other courses drawn on the same ground, as outlines. The course asked for (`self`, "w123" or "r45") and the pieces it is made of are not others. */
export function otherCourses(elements: any[], self: string): OsmArea[] {
  const golf = (elements || []).filter((e) => e?.tags?.leisure === "golf_course" && !(e.type === "way" && self === `w${e.id}`) && !(e.type === "relation" && self === `r${e.id}`));
  const mine = new Set<any>((elements || []).filter((e) => e?.type === "relation" && self === `r${e.id}` && Array.isArray(e.members)).flatMap((e) => e.members.map((m: any) => m.ref))), ring = (g: any[]) => g.map((p: any) => [p.lon, p.lat]);
  return golf.flatMap((e): OsmArea[] => {
    if (e.type === "way") return Array.isArray(e.geometry) && closed(e.geometry) ? [{ name: String(e.tags.name || ""), tags: e.tags, ...(mine.has(e.id) ? { piece: true } : {}), outline: { type: "Polygon", coordinates: [ring(e.geometry)] } }] : [];
    if (e.type !== "relation" || !Array.isArray(e.members)) return [];
    const rings = (role: string) => hmStitch(e.members.filter((m: any) => (m.role || "outer") === role && Array.isArray(m.geometry)).map((m: any) => ring(m.geometry))).filter((x) => x.closed).map((x) => x.ring), inner = rings("inner");
    const outer = rings("outer"); return outer.length ? [{ name: String(e.tags.name || ""), tags: e.tags, outline: { type: "MultiPolygon", coordinates: outer.map((o) => [o, ...inner]) } }] : [];
  });
}

/** How many holes the course itself says it has, and its total par, from the tags on its outline ("golf:course=18_hole", "holes=18", "golf:par=72").
 *  null = it does not say. `clash`: it says two different things, or something that is no one number ("9;18"); `same` are the tags of other outlines of
 *  the same ground, which can contradict it and never speak for it. */
export function osmDeclared(tags: any, same: any[] = []): { holes: number | null; par: number | null; clash: string[] } {
  const clash: string[] = [];
  const read = (keys: string[], re: RegExp, ok: (n: number) => boolean) => { const said = (t: any) => keys.map((k) => String(t?.[k] ?? "").trim()).filter(Boolean), num = (x: string) => { const n = Number(re.exec(x.toLowerCase())?.[1] ?? NaN); return ok(n) ? n : NaN; };
    const v = said(tags), n = v.map(num), all = [...v, ...same.flatMap(said)].filter((x) => /\d/.test(x)); // a word ("championship") is no count
    if (all.some((x) => Number.isNaN(num(x)) || num(x) !== num(all[0]))) { clash.push(...new Set(all)); return null; }
    return n.length && n.every((x) => x === n[0]) ? n[0] : null; };
  return { holes: read(["golf:course", "golf:holes", "holes"], /^(\d{1,2})(?:[ _-]?holes?)?$/, (n) => n >= 1 && n <= 72), par: read(["golf:par", "par"], /^(\d{2})$/, (n) => n >= 27 && n <= 108), clash };
}

export interface MapHole { num: number; par: number; yards: number; si: number }
export type OsmReason = "no-holes" | "several-courses" | "contradictory" | "incomplete" | "count-differs" | "count-unknown";
/** ok = this course's whole card, and the map says it is whole. Otherwise `holes` is what is known so far: nine or eighteen rows, unknown values 0. */
export type OsmCard = { ok: true; holes: MapHole[] } | { ok: false; reason: OsmReason; holes: MapHole[]; mapped: number; clash?: string[] };

/** Three places on a hole's line: its start, halfway along it, its end. */
function places(g: any[]): { lat: number; lng: number }[] {
  const p = g.map((q: any) => ({ lat: Number(q?.lat), lng: Number(q?.lon) })), k = Math.cos((p[0].lat * Math.PI) / 180), d = (a: any, b: any) => Math.hypot(a.lat - b.lat, (a.lng - b.lng) * k);
  let left = p.slice(1).reduce((s, q, i) => s + d(p[i], q), 0) / 2, mid = p[0]; for (let i = 1; i < p.length; i++) { const l = d(p[i - 1], p[i]); if (l >= left) { const t = l ? left / l : 0; mid = { lat: p[i - 1].lat + (p[i].lat - p[i - 1].lat) * t, lng: p[i - 1].lng + (p[i].lng - p[i - 1].lng) * t }; break; } left -= l; }
  return [p[0], mid, p[p.length - 1]];
}
const areaOf = (g: any) => polysOf(g).reduce((s, p) => s + Math.abs(p[0].reduce((a: number, q: any, i: number) => { const r = p[0][(i + 1) % p[0].length]; return a + q[0] * r[1] - r[0] * q[1]; }, 0) / 2), 0);

/** The holes of this course, and whether they are its whole card. A hole is this course's when most of it (two of: start, middle, end) is inside the
 *  outline, and it is not more another course's: a small course inside a big one keeps its own holes, and the same ground drawn twice is one course. */
export function osmCard(outline: any, elements: any[], opt: { tags?: any; others?: OsmArea[]; name?: string } = {}): OsmCard {
  const count = (g: any, at: { lat: number; lng: number }[]) => at.filter((q) => inOutline(g, q.lat, q.lng)).length, size = areaOf(outline);
  const others = (opt.others || []).filter((o) => !o.piece && !(low(o.name) && low(o.name) === low(opt.name))).map((o) => ({ g: o.outline, size: areaOf(o.outline) }));
  const hs = (elements || []).filter((e) => { if (e?.type !== "way" || e.tags?.golf !== "hole" || !Array.isArray(e.geometry) || !e.geometry.length) return false;
    const at = places(e.geometry), n = count(outline, at); return n >= 2 && !others.some((o) => { const m = count(o.g, at); return m > n || (m >= 2 && m === n && o.size < size * 0.9); }); });
  // The same ground outlined twice: both outlines speak about this one course.
  const twins = (opt.others || []).filter((o) => { const s = areaOf(o.outline); return s >= size * 0.9 && s <= size / 0.9 && hs.length > 0 && hs.filter((e) => count(o.outline, places(e.geometry)) >= 2).length >= hs.length * 0.9; });
  const said = osmDeclared(opt.tags, twins.map((o) => o.tags));
  const whole = (v: any) => (/^\d{1,2}$/.test(String(v ?? "").trim()) ? Number(v) : 0);
  const read = hs.map((h) => ({ num: whole(h.tags.ref), par: whole(h.tags.par), yards: 0, si: whole(h.tags.handicap) })).sort((a, b) => a.num - b.num), n = read.length;
  const several = new Set(hs.map((h) => low(h.tags["golf:course:name"]))).size > 1 || read.some((h, i) => h.num > 0 && h.num === read[i - 1]?.num), named = read.length > 0 && read.every((h, i) => h.num === i + 1);
  // What to show when it is not proven: the count the course states; else nine only for exactly the holes 1 to 9 with no stroke index above 9.
  const rows = said.holes === 9 || said.holes === 18 ? said.holes : !several && n === 9 && named && read.every((h) => h.si <= 9) ? 9 : 18, once = (f: (h: MapHole) => number, v: number) => read.filter((h) => f(h) === v).length === 1;
  const show = (): MapHole[] => Array.from({ length: rows }, (_, i) => { const h = several || (said.holes || 0) > 18 ? undefined : read.find((x) => x.num === i + 1); return { num: i + 1, par: h && h.par >= 3 && h.par <= 6 ? h.par : 0, yards: 0, si: h && h.si >= 1 && h.si <= rows && once((x) => x.si, h.si) ? h.si : 0 }; });
  const no = (reason: OsmReason): OsmCard => ({ ok: false, reason, holes: show(), mapped: n, ...(said.clash.length ? { clash: said.clash } : {}) });
  if (!n) return no("no-holes");
  if (several) return no("several-courses");
  if (said.clash.length) return no("contradictory"); // whatever else fits: a total par never settles which of two counts is true
  if (said.holes != null && said.holes !== n) return no("count-differs");
  if ((n !== 9 && n !== 18) || !named || read.some((h) => h.par < 3 || h.par > 6) || !validateSiRow(read.map((h) => ({ ...h })))) return no("incomplete");
  if (said.par != null && said.par !== read.reduce((a, h) => a + h.par, 0)) return no("count-differs");
  return said.holes == null && said.par == null ? no("count-unknown") : { ok: true, holes: read };
}
/** The same reason for whoever keeps the course data. */
export function osmWhy(c: Extract<OsmCard, { ok: false }>, tags: any): string {
  const d = osmDeclared(tags), k = `${c.mapped} mapped hole${c.mapped === 1 ? "" : "s"}`;
  return c.reason === "no-holes" ? "The map has the course and none of its holes." : c.reason === "several-courses" ? `${k}, and a number or a course name appears twice: more than one course or layout shares this outline.`
    : c.reason === "contradictory" ? `${k}; the map contradicts itself about the course (${(c.clash || []).join(", ").slice(0, 80)}), so none of it is taken as the hole count.`
    : c.reason === "count-differs" ? `${k}; the course says ${[d.holes ? `${d.holes} holes` : "", d.par ? `par ${d.par}` : ""].filter(Boolean).join(", ")}, which does not match.`
    : c.reason === "incomplete" ? `${k}; a number, par or stroke index is missing or does not fit.` : `${k} with par and stroke index, and nothing says how many holes the course has.`;
}
