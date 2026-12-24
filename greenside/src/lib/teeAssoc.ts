// WS-G (P3b) — tee-specific hole geometry + collision-safe hole-map keys. Pure, shared by the worker (course QA,
// hole-map routes, catalog DO) and the client (hole view, offline cache). Unit-tested in
// worker/p3b_tee_geometry_test.mjs.
//
// 1. TEE ASSOCIATION. A mapped hole carries the hole line (its first vertex is conventionally the BACK tee), the
//    green, and zero or more golf=tee polygons. The golfer plays ONE scorecard tee. This module associates that
//    tee with ONE mapped tee box, with a confidence, using only evidence that is physically on the map:
//      - hole identity      the mapped hole's ref equals the card hole number; tagged par (if any) agrees
//      - layout identity    the map belongs to this course (scope / not flagged as another course's geometry)
//      - hole direction     the box sits on the tee end of THIS hole (on the first leg's axis, not ahead of
//                           the first leg, not off to the side where a neighbouring hole's tee would be)
//      - green geometry     straight-line distance from each box to the green centre
//      - card evidence      the selected tee's printed yardage and (when known) the rank order of every tee
//    It NEVER computes a coordinate from a yardage (no "walk 343 yds back from the green" / no scaling): it only
//    chooses among boxes that exist on the map, or uses an ADMIN-VERIFIED tee coordinate stored on the hole
//    (`hole.teeSets[teeName]`). When the evidence is not strong the result is "uncertain" and the hole view keeps
//    the concise "≈ mapped tee" origin label.
//
// 2. MAP KEYS. Saved hole maps were keyed only by the course coordinate rounded to 4 dp ("lat,lng"). Two courses
//    at one facility (27/36-hole clubs, a shared clubhouse geocode) therefore read and wrote the SAME saved map.
//    The scoped key appends the course identity ("lat,lng|scope"). Legacy keys are still read (and copied into
//    the scoped key on first use when the legacy map is plausibly this course's); they are never rewritten.

import { nameSimilarity, nameTokens } from "./courseIdentify";
import { teePlayYards } from "./holeAssoc"; // P12F — dogleg-aware playing distance from a tee position

export type LL = [number, number]; // [lat, lng] — the hole-map storage order

// ---------------------------------------------------------------- map keys

/** Do two names denote the same course? Similar token sets, and NOT each carrying a distinguishing token the
 *  other lacks ("Brown Deer North" vs "Brown Deer South" are two courses; "Brown Deer Park" vs "Brown Deer Park
 *  Golf Course" are one). */
export function sameCourseName(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  if (nameSimilarity(a, b) < 0.6) return false;
  const A = new Set(nameTokens(a)), B = new Set(nameTokens(b));
  const aOnly = [...A].some((t) => !B.has(t)), bOnly = [...B].some((t) => !A.has(t));
  return !(aOnly && bOnly);
}

/** Stable course identity for map keys: the course name, lower-case alphanumerics only (max 48). */
export function mapScope(name: string | null | undefined): string | null {
  const s = String(name || "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 48);
  if (!s || s === "crowd" || s === "osm" || s.length < 3) return null;
  return s;
}
export const legacyMapKey = (lat: number, lng: number) => `${Number(lat).toFixed(4)},${Number(lng).toFixed(4)}`;
/** Scoped key "lat,lng|scope", or the legacy key when there is no usable course identity. */
export function scopedMapKey(lat: number, lng: number, courseName?: string | null): string {
  const sc = mapScope(courseName);
  return sc ? `${legacyMapKey(lat, lng)}|${sc}` : legacyMapKey(lat, lng);
}

/**
 * May a LEGACY (coordinate-only) saved map be adopted for course `scope`? Conservative: a legacy map is adopted
 * only when nothing marks it as another course's — it is not already claimed by another scope, a hand/crowd-mapped
 * map's recorded course name matches, its own scope stamp (if any) matches, and it does not hold more holes than
 * this layout could use (a 27-hole facility map is not handed to one 18).
 */
export function legacyAdoptable(o: { scope: string; courseName?: string | null; legacyName?: string | null; legacyMapScope?: string | null; legacyOsmName?: string | null; legacyHoles?: number; wantHoles?: number; claimedBy?: string[] }): { ok: boolean; reason: string } {
  const claimed = (o.claimedBy || []).filter((s) => s && s !== o.scope);
  if (claimed.length) return { ok: false, reason: `claimed by ${claimed[0]}` };
  if (o.legacyMapScope && o.legacyMapScope !== o.scope) return { ok: false, reason: "stamped for another course" };
  const nm = mapScope(o.legacyName);
  if (nm && nm !== o.scope) return { ok: false, reason: "mapped under another course name" };
  // An OSM map records the name of the course boundary it was parsed from (since WS-G): it must be this course.
  if (o.legacyOsmName && o.courseName && !sameCourseName(o.legacyOsmName, o.courseName)) return { ok: false, reason: `parsed from the "${o.legacyOsmName}" boundary` };
  const lh = Number(o.legacyHoles) || 0, wh = Number(o.wantHoles) || 0;
  if (wh && lh > wh && !(wh === 9 && lh <= 18)) return { ok: false, reason: `map has ${lh} holes for a ${wh}-hole layout` };
  return { ok: true, reason: "ok" };
}

// ---------------------------------------------------------------- geometry helpers

const R = 6371000, D = Math.PI / 180;
export function havM(a: number[], b: number[]): number {
  const dLa = (b[0] - a[0]) * D, dLn = (b[1] - a[1]) * D;
  const x = Math.sin(dLa / 2) ** 2 + Math.cos(a[0] * D) * Math.cos(b[0] * D) * Math.sin(dLn / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
const toYds = (m: number) => Math.round(m * 1.09361);
const isPt = (p: any): p is LL => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]);
export const ringCentroid = (ring: number[][]): LL => { let la = 0, ln = 0; for (const p of ring) { la += p[0]; ln += p[1]; } return [la / ring.length, ln / ring.length]; };
// Local metric plane around `o` (east, north in metres).
const enu = (o: number[], p: number[]) => [(p[1] - o[1]) * 111320 * Math.cos(o[0] * D), (p[0] - o[0]) * 110540];
function pointInRing(p: number[], ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [yi, xi] = ring[i], [yj, xj] = ring[j];
    if ((yi > p[0]) !== (yj > p[0]) && p[1] < ((xj - xi) * (p[0] - yi)) / (yj - yi || 1e-12) + xi) inside = !inside;
  }
  return inside;
}

export type TeeBox = {
  idx: number;            // index into hole.tees; -1 = the hole line's start point (no polygon there)
  c: LL;                  // box centroid (or the line start)
  distYds: number;        // straight line to the green centre
  playYds: number;        // P12F — along the mapped centreline to the green centre (follows a dogleg): what a card prints
  alongM: number;         // position along the first leg (0 = line start, + toward the green)
  lateralM: number;       // distance off the first leg's axis
  onHole: boolean;        // passes the hole-direction test
  lineStart: boolean;     // the hole line starts in / at this box
};

/** Every mapped tee box of a hole, measured against the hole's own direction and green. */
export function teeBoxes(mh: any): TeeBox[] {
  const green = isPt(mh?.greenC) ? mh.greenC : null;
  const line: number[][] = Array.isArray(mh?.line) ? mh.line.filter(isPt) : [];
  const start = isPt(mh?.tee) ? mh.tee : line[0] || null;
  if (!green || !start) return [];
  // First leg: line start -> first vertex at least 30 m away (else the green).
  let leg = green as number[];
  for (const p of line.slice(1)) if (havM(start, p) >= 30) { leg = p; break; }
  const [lx, ly] = enu(start, leg); const legLen = Math.hypot(lx, ly) || 1; const ux = lx / legLen, uy = ly / legLen;
  const measure = (c: LL, idx: number, lineStart: boolean): TeeBox => {
    const [px, py] = enu(start, c);
    const alongM = px * ux + py * uy, lateralM = Math.abs(px * uy - py * ux);
    // On this hole: beside the first leg (<= 45 m off its axis), not past 60% of the first leg, not more than
    // 150 m behind the line start, and closer to this green than a far-away box would be.
    const onHole = lateralM <= 45 && alongM <= legLen * 0.6 && alongM >= -150;
    const dist = toYds(havM(c, green)), play = teePlayYards(mh, c);
    return { idx, c, distYds: dist, playYds: play != null && play >= dist ? Math.round(play) : dist, alongM: Math.round(alongM), lateralM: Math.round(lateralM), onHole, lineStart };
  };
  const out: TeeBox[] = [];
  let startInBox = false;
  (Array.isArray(mh.tees) ? mh.tees : []).forEach((ring: any, i: number) => {
    if (!Array.isArray(ring) || ring.length < 3 || !ring.every(isPt)) return;
    const c = ringCentroid(ring);
    const ls = pointInRing(start, ring) || havM(c, start) <= 12;
    if (ls) startInBox = true;
    out.push(measure(c, i, ls));
  });
  if (!startInBox) out.push(measure(start as LL, -1, true));
  return out.sort((a, b) => b.distYds - a.distYds);
}

export type TeeAssocStatus = "verified" | "probable" | "uncertain" | "none";
export type TeeAssoc = {
  status: TeeAssocStatus;
  tee: string | null;
  box: number | null;        // chosen box idx (-1 = line start) — null when none chosen
  origin: LL | null;         // measuring origin for this tee; null = keep the hole line's start (legacy)
  originYds: number | null;  // origin -> green centre, straight line
  originPlayYds?: number | null; // P12F — origin -> green centre along the centreline (the tee set's playing distance)
  confidence: number;        // 0..1
  boxes: TeeBox[];
  reasons: string[];
  label: string;             // concise distance-origin caption for the hole view
};

export type TeeAssocInput = {
  mapHole: any;                                    // the mapped hole (ref, par, line, tee, greenC, tees, teeSets)
  card: { num: number; par?: number | null; yards?: number | null };  // the selected tee's card hole
  tee: string | null;                              // selected tee name
  allTees?: { name: string; yards: number | null }[] | null;          // every card tee's yardage for this hole
  layoutOk?: boolean;                              // false when the map is known to be another course's geometry
};

const playOf = (mh: any, c: LL, green: number[]) => { const d = toYds(havM(c, green)), p = teePlayYards(mh, c); return p != null && p >= d ? Math.round(p) : d; };
const close = (card: number, map: number) => Math.abs(card - map) <= Math.max(12, card * 0.04);

/** Verified tee coordinate stored on a hole by course QA, if any. */
export function verifiedTee(mh: any, tee: string | null): { c: LL; box: number | null } | null {
  if (!tee || !mh || !mh.teeSets || typeof mh.teeSets !== "object") return null;
  const t = mh.teeSets[tee];
  return t && t.verified && isPt(t.c) ? { c: [Number(t.c[0]), Number(t.c[1])], box: Number.isInteger(t.box) ? t.box : null } : null;
}

export function associateTee(inp: TeeAssocInput): TeeAssoc {
  const mh = inp.mapHole, tee = inp.tee || null;
  const boxes = teeBoxes(mh);
  const none = (reason: string, status: TeeAssocStatus = "none"): TeeAssoc => ({ status, tee, box: null, origin: null, originYds: null, confidence: 0, boxes, reasons: [reason], label: "≈ mapped tee" });
  if (!mh) return none("Hole not mapped.");
  const green = isPt(mh.greenC) ? mh.greenC : null;
  // Admin-verified tee-specific coordinates win (still only if the green exists to measure to).
  const v = verifiedTee(mh, tee);
  if (v && green) return { status: "verified", tee, box: v.box, origin: v.c, originYds: toYds(havM(v.c, green)), originPlayYds: playOf(mh, v.c, green), confidence: 1, boxes, reasons: ["Tee box confirmed in course QA."], label: `From ${tee} tee` };
  if (!green) return none("No green on the map to measure to.");
  if (Number(mh.ref) !== Number(inp.card.num)) return none("Mapped hole number does not match the card.");
  if (mh.par && inp.card.par && Number(mh.par) !== Number(inp.card.par)) return none(`Mapped par ${mh.par} differs from card par ${inp.card.par} — likely another hole or course.`);
  if (inp.layoutOk === false) return none("The map may belong to another course at this facility.");
  const y = Number(inp.card.yards) > 0 ? Number(inp.card.yards) : null;
  if (!tee || !y) return none("No card yardage for the selected tee.", "uncertain");
  const onHole = boxes.filter((b) => b.onHole);
  if (!onHole.length) return none("No mapped tee box lies on this hole's line.", "uncertain");
  // P12F — a printed yardage is the distance the hole PLAYS from that tee (round the dogleg), so a box is compared by
  // its distance along the mapped centreline; on a straight hole that is the straight-line distance.
  const fits = onHole.filter((b) => close(y, b.playYds));
  const reasons: string[] = [];
  if (!fits.length) return { ...none(`No mapped tee box sits at the ${tee} card distance (${y} yds); boxes: ${onHole.map((b) => "≈" + b.playYds).join(", ")}.`, "uncertain") };
  if (fits.length > 1) return { ...none(`${fits.length} mapped tee boxes fit ${y} yds — ambiguous.`, "uncertain") };
  const pick = fits[0];
  let conf = 0.6;
  reasons.push(`Box ≈${pick.playYds} yds from the green fits the ${tee} card (${y} yds).`);
  // Separation from the next-closest candidate box.
  const others = onHole.filter((b) => b !== pick);
  const gap = others.length ? Math.min(...others.map((b) => Math.abs(b.playYds - y))) : Infinity;
  if (gap >= 15) { conf += 0.1; reasons.push(gap === Infinity ? "Only box on this hole." : `Next box is ${gap} yds further from the card distance.`); }
  // Rank order: the k-th longest tee should be the k-th farthest box (same count of distinct tees and boxes).
  const teesY = (inp.allTees || []).filter((t) => t && t.name && Number(t.yards) > 0).map((t) => ({ name: t.name, y: Number(t.yards) }));
  if (teesY.length >= 2) {
    const distinct: { name: string; y: number }[] = [];
    for (const t of [...teesY].sort((a, b) => b.y - a.y)) if (!distinct.some((d) => Math.abs(d.y - t.y) < 8)) distinct.push(t);
    const rankT = distinct.findIndex((t) => t.name === tee || Math.abs(t.y - y) < 8);
    const rankB = onHole.indexOf(pick); // onHole is sorted farthest first
    if (distinct.length === onHole.length && rankT >= 0) {
      if (rankT === rankB) { conf += 0.2; reasons.push(`Rank order agrees: tee ${rankT + 1} of ${distinct.length} by length is box ${rankB + 1} of ${onHole.length}.`); }
      else { conf -= 0.3; reasons.push(`Rank order disagrees (tee ${rankT + 1} vs box ${rankB + 1}).`); }
    } else reasons.push(`${distinct.length} distinct card tees vs ${onHole.length} mapped boxes — rank order not usable.`);
  }
  if (mh.par && inp.card.par && Number(mh.par) === Number(inp.card.par)) { conf += 0.05; reasons.push("Mapped par agrees."); }
  conf = Math.max(0, Math.min(0.95, Math.round(conf * 100) / 100)); // never 1.0 without a person
  const status: TeeAssocStatus = conf >= 0.8 ? "probable" : "uncertain";
  return { status, tee, box: pick.idx, origin: status === "probable" ? pick.c : null, originYds: status === "probable" ? pick.distYds : null, originPlayYds: status === "probable" ? pick.playYds : null, confidence: conf, boxes, reasons, label: status === "probable" ? `≈ ${tee} tee` : "≈ mapped tee" };
}

/** Course-QA table: the association of every card tee on every mapped hole. */
export function associateCourse(card: { holes: { num: number; par?: number | null; nine?: string | null }[]; tees?: { name: string; holes?: { num: number; yards?: number | null; nine?: string | null }[] }[] | null }, map: any, opts: { layoutOk?: boolean } = {}) {
  const holes: any[] = Array.isArray(map?.holes) ? map.holes : [];
  const byRef = new Map<number, any>(); for (const h of holes) if (Number.isFinite(h?.ref) && !byRef.has(h.ref)) byRef.set(h.ref, h);
  const tees = (card.tees || []).filter((t) => t && Array.isArray(t.holes) && t.holes.length);
  const yOf = (t: any, n: number) => { const h = (t.holes || []).find((x: any) => Number(x.num) === n && !x.nine); return h && Number(h.yards) > 0 ? Number(h.yards) : null; };
  return (card.holes || []).filter((h) => !h.nine).sort((a, b) => a.num - b.num).map((ch) => {
    const mh = byRef.get(Number(ch.num)) || null;
    const allTees = tees.map((t) => ({ name: t.name, yards: yOf(t, ch.num) }));
    const byTee = tees.map((t) => associateTee({ mapHole: mh, card: { num: ch.num, par: ch.par ?? null, yards: yOf(t, ch.num) }, tee: t.name, allTees, layoutOk: opts.layoutOk }));
    return { num: ch.num, par: ch.par ?? null, mapped: !!mh, boxes: mh ? teeBoxes(mh) : [], tees: byTee.map((a, i) => ({ name: tees[i].name, cardYds: allTees[i].yards, status: a.status, box: a.box, confidence: a.confidence, originYds: a.originYds, playYds: a.originPlayYds ?? null, reasons: a.reasons })) };
  });
}

/** The hole as the hole view should draw/measure it for the selected tee: a shallow copy with `tee` (and the
 *  derived straight-line `teeToGreenYds`) moved to the associated origin when one is verified or probable. */
export function holeForTee(mh: any, a: TeeAssoc): any {
  if (!mh || !a.origin || !isPt(mh.greenC)) return mh;
  return { ...mh, tee: a.origin, teeToGreenYds: a.originYds ?? toYds(havM(a.origin, mh.greenC)), teePlayYds: a.originPlayYds ?? playOf(mh, a.origin, mh.greenC), _teeAssoc: { status: a.status, tee: a.tee, box: a.box } };
}
