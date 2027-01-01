// P12R3 — golfer pin suggestions: plausibility, near-duplicate detection and the limits that bound the review queue.
// Pure (no storage, no network) so every rule is unit-testable. Nothing here is specific to any course: the checks
// use only the pin itself, the course's catalog coordinate, whatever geometry is already mapped for that course and
// the scorecard row of that hole when the catalog has one. Par is never read and never inferred.
//
// What is REFUSED (the pin cannot be this hole of this course, so it is neither filed nor kept on the device):
//   bad-coordinate   not a real position (non-finite, out of range, or the 0,0 "null island" default)
//   far-from-course  more than FAR_M from the course's catalog coordinate (or, for a course the catalog does not
//                    know, from the coordinate the round is being played at)
//   off-course       the course already has MAPPED_MIN holes mapped and the pin is more than OFF_M from all of them
//   bad-separation   tee and green given together and closer than SEP_MIN_M or further than SEP_MAX_M
//   card-distance    tee and green given together and the straight line is under CARD_LO or over CARD_HI of the
//                    scorecard's yardage range for that hole (a dogleg plays longer than its straight line, a hole
//                    never plays much shorter)
// What is FLAGGED for the administrator (filed, shown with the reason):
//   card-distance-review  outside CARD_REVIEW_LO..CARD_REVIEW_HI of the scorecard range (with the suggested end plus
//                         the mapped other end when only one end was pinned)
//   moves-far             a pinned end is more than MOVE_FLAG_M from where that end is mapped now
//   far-from-mapped       the course has some mapped holes (fewer than MAPPED_MIN) and the pin is over OFF_M from them
// An ADMINISTRATOR's geometry write (own pin, accepted suggestion, workspace save / publish / restore, Course Mapper
// export) on a catalog course with a known location is held to the same FAR_M rule (farNewGeometry): a new position
// beyond it is refused unless the administrator overrides with a reason, which is audited.
import { geoMeters, type LL, type CardHole } from "../src/lib/holeAssoc";

export const PIN_RULES = {
  FAR_M: 5000, OFF_M: 1500, MAPPED_MIN: 6, SEP_MIN_M: 20, SEP_MAX_M: 1000,
  CARD_LO: 0.4, CARD_HI: 1.4, CARD_REVIEW_LO: 0.6, CARD_REVIEW_HI: 1.15, MOVE_FLAG_M: 150, SAME_M: 8,
} as const;
/** Queue limits (bounded storage). A source is one account, or one guest network address (hashed). */
export const PIN_CAPS = {
  HOLE_OPEN: 12,        // open suggestions for one hole of one map
  KEY_OPEN: 150,        // open suggestions for one map
  KEY_ROWS: 400,        // open + decided rows kept for one map (oldest decided go first)
  GLOBAL_OPEN: 3000,    // open suggestions in the whole catalog
  GLOBAL_DECIDED: 5000, // decided rows kept in the whole catalog
  SRC_OPEN_ACCOUNT: 80, // open suggestions one account may have waiting (all courses)
  SRC_OPEN_GUEST: 24,   // ... one guest address
  SRCS_PER_ROW: 40,     // distinct reporters remembered on one merged suggestion
} as const;
/** Request rate limits (worker/ratelimit.ts buckets). An 18-hole round pins at most 36 ends over several hours. */
export const PIN_RATES = {
  account: [{ windowMs: 600000, max: 30 }, { windowMs: 86400000, max: 150 }],
  guestIp: [{ windowMs: 600000, max: 12 }, { windowMs: 86400000, max: 60 }],
  ip: [{ windowMs: 600000, max: 60 }, { windowMs: 86400000, max: 400 }], // a signed-in golfer's address (shared networks)
} as const;

const M2Y = 1.0936133;
export const validCoord = (p: any): p is LL => Array.isArray(p) && p.length >= 2 && typeof p[0] === "number" && typeof p[1] === "number"
  && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180 && !(Math.abs(p[0]) < 1e-6 && Math.abs(p[1]) < 1e-6);

export type PinMeasure = {
  teeFromCourseM: number | null; greenFromCourseM: number | null;
  nearestMappedM: number | null;          // the pin furthest from mapped geometry: its distance to the nearest mapped point
  mappedHoles: number;
  teeMoveM: number | null; greenMoveM: number | null; // from where that end of this hole is mapped now
  sepYds: number | null;                  // tee to green as it would stand (a pinned end + the mapped other end)
  sepOwn: boolean;                        // both ends of sepYds were pinned in this suggestion
  mappedYds: number | null;               // tee to green as mapped now
  cardMin: number | null; cardMax: number | null; // the scorecard's yardage range for this hole (yards)
};
export type PinCheck = { ok: boolean; reason?: string; flags: string[]; m: PinMeasure };

const holePts = (h: any): LL[] => { const out: LL[] = []; for (const p of [h?.tee, h?.greenC, ...(Array.isArray(h?.line) ? h.line : [])]) if (validCoord(p)) out.push([p[0], p[1]]); return out; };

/** Judge one suggested pin. `mapHoles` is the course's saved map (may be empty); `card` the scorecard row or null. */
export function pinPlausibility(q: { tee: any; green: any; courseAt?: any; mapHoles?: any[] | null; holeNum: number; card?: CardHole | null }): PinCheck {
  const R = PIN_RULES, flags: string[] = [];
  const m: PinMeasure = { teeFromCourseM: null, greenFromCourseM: null, nearestMappedM: null, mappedHoles: 0, teeMoveM: null, greenMoveM: null, sepYds: null, sepOwn: false, mappedYds: null, cardMin: null, cardMax: null };
  const no = (reason: string): PinCheck => ({ ok: false, reason, flags, m });
  const tee: LL | null = q.tee == null ? null : validCoord(q.tee) ? [q.tee[0], q.tee[1]] : (undefined as any);
  const green: LL | null = q.green == null ? null : validCoord(q.green) ? [q.green[0], q.green[1]] : (undefined as any);
  if (tee === undefined || green === undefined || (!tee && !green)) return no("bad-coordinate");
  if (!Number.isInteger(q.holeNum) || q.holeNum < 1 || q.holeNum > 36) return no("bad-coordinate");
  const pins = [tee, green].filter(Boolean) as LL[];
  const at: LL | null = validCoord(q.courseAt) ? q.courseAt : null;
  if (at) { if (tee) m.teeFromCourseM = Math.round(geoMeters(at, tee)); if (green) m.greenFromCourseM = Math.round(geoMeters(at, green)); }
  if (pins.some((p) => at && geoMeters(at, p) > R.FAR_M)) return no("far-from-course");
  const holes = (Array.isArray(q.mapHoles) ? q.mapHoles : []).filter((h) => h && typeof h === "object");
  const mapped = holes.map(holePts).filter((a) => a.length);
  m.mappedHoles = mapped.length;
  if (mapped.length) {
    const all = mapped.flat();
    m.nearestMappedM = Math.round(Math.max(...pins.map((p) => Math.min(...all.map((x) => geoMeters(p, x))))));
    if (m.nearestMappedM > R.OFF_M) { if (mapped.length >= R.MAPPED_MIN) return no("off-course"); flags.push("far-from-mapped"); }
  }
  const cur = holes.find((h) => Number(h?.ref) === q.holeNum) || null;
  const curTee: LL | null = cur && validCoord(cur.tee) ? cur.tee : null, curGreen: LL | null = cur && validCoord(cur.greenC) ? cur.greenC : null;
  if (tee && curTee) m.teeMoveM = Math.round(geoMeters(tee, curTee));
  if (green && curGreen) m.greenMoveM = Math.round(geoMeters(green, curGreen));
  if (curTee && curGreen) m.mappedYds = Math.round(geoMeters(curTee, curGreen) * M2Y);
  if ((m.teeMoveM ?? 0) > R.MOVE_FLAG_M || (m.greenMoveM ?? 0) > R.MOVE_FLAG_M) flags.push("moves-far");
  if (tee && green) { const d = geoMeters(tee, green); if (d < R.SEP_MIN_M || d > R.SEP_MAX_M) return no("bad-separation"); }
  const a = tee || curTee, b = green || curGreen;
  if (a && b) { m.sepYds = Math.round(geoMeters(a, b) * M2Y); m.sepOwn = !!(tee && green); }
  const c = q.card || null;
  if (c) {
    const ys = [c.yardsMin, c.yardsMax, c.yards, ...(Array.isArray((c as any).tees) ? (c as any).tees : [])].map(Number).filter((v) => Number.isFinite(v) && v > 0);
    if (ys.length) { m.cardMin = Math.round(Math.min(...ys)); m.cardMax = Math.round(Math.max(...ys)); }
  }
  if (m.sepYds != null && m.cardMin != null && m.cardMax != null) {
    if (m.sepOwn && (m.sepYds < m.cardMin * R.CARD_LO || m.sepYds > m.cardMax * R.CARD_HI)) return no("card-distance");
    if (m.sepYds < m.cardMin * R.CARD_REVIEW_LO || m.sepYds > m.cardMax * R.CARD_REVIEW_HI) flags.push("card-distance-review");
  }
  return { ok: true, flags, m };
}

/** Every stored position of one hole: its ends, centerline, drawn shapes (green, tee boxes, fairways, hazards), the
 *  workspace's marks and each tee set's own point. */
export function holeGeoPoints(h: any): LL[] {
  const out: LL[] = []; const add = (p: any) => { if (validCoord(p)) out.push([p[0], p[1]]); }; const ring = (r: any) => { if (Array.isArray(r)) for (const p of r) add(p); };
  if (!h || typeof h !== "object") return out;
  add(h.tee); add(h.greenC); ring(h.line); ring(h.green);
  for (const r of Array.isArray(h.tees) ? h.tees : []) ring(r);
  for (const r of Array.isArray(h.fairways) ? h.fairways : []) ring(r);
  for (const z of Array.isArray(h.hazards) ? h.hazards : []) ring(z?.poly);
  for (const m of Array.isArray(h.marks) ? h.marks : []) ring(m?.pts);                 // workspace marks (point / line / area)
  if (h.teeSets && typeof h.teeSets === "object") for (const t of Object.values(h.teeSets)) add((t as any)?.c); // a tee set's own point
  return out;
}
export type FarGeo = { holes: number[]; points: number; maxM: number; limitM: number };
/** The geographic rule a golfer's pin is held to (FAR_M from the course's catalog location), for an ADMINISTRATOR's
 *  geometry write. Only positions the write ADDS are judged (a position already in `before` is not this write's), so
 *  renumbering or touching up a hole of a map that already stands far from the stored location refuses nothing.
 *  null = the course has no known location, or nothing new lies beyond the limit. */
export function farNewGeometry(courseAt: any, before: any[] | null | undefined, after: any[] | null | undefined, limitM: number = PIN_RULES.FAR_M): FarGeo | null {
  if (!validCoord(courseAt)) return null;
  const k = (p: LL) => `${p[0].toFixed(7)},${p[1].toFixed(7)}`;
  const had = new Set<string>(); for (const h of Array.isArray(before) ? before : []) for (const p of holeGeoPoints(h)) had.add(k(p));
  const holes: number[] = []; let points = 0, maxM = 0;
  for (const h of Array.isArray(after) ? after : []) {
    let far = 0;
    for (const p of holeGeoPoints(h)) { if (had.has(k(p))) continue; const d = geoMeters(courseAt, p); if (d > limitM) { far++; if (d > maxM) maxM = d; } }
    if (far) { points += far; const ref = Number(h?.ref); if (Number.isFinite(ref) && !holes.includes(ref)) holes.push(ref); }
  }
  return points ? { holes: holes.sort((x, y) => x - y).slice(0, 36), points, maxM: Math.round(maxM), limitM } : null;
}
/** Characters an administrator's override reason needs before a far-from-course write is taken. */
export const GEO_OVERRIDE_MIN = 12;

/** Two suggestions for one hole say the same thing: the same ends were pinned and each lies within SAME_M. */
export function samePin(a: { tee: any; green: any }, b: { tee: any; green: any }, withinM: number = PIN_RULES.SAME_M): boolean {
  const at = validCoord(a.tee) ? a.tee : null, ag = validCoord(a.green) ? a.green : null, bt = validCoord(b.tee) ? b.tee : null, bg = validCoord(b.green) ? b.green : null;
  if (!!at !== !!bt || !!ag !== !!bg || (!at && !ag)) return false;
  return (!at || geoMeters(at, bt as LL) <= withinM) && (!ag || geoMeters(ag, bg as LL) <= withinM);
}

/** The reporter tag of a guest: a keyed hash of the network address (the address itself is never stored). */
export async function guestTag(ip: string, salt: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`pin|${salt}|${ip}`)));
  return "ip:" + [...d.slice(0, 8)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
