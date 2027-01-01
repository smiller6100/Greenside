// P12 §2 — course measurement + hole association engine. Pure, shared by the worker (course choice at multi-course
// facilities, saved-map validation before reuse, admin QA) and the client (admin mapping workspace).
//
// The official scorecard is the authority for par / stroke index / yardage. OSM geometry is independent evidence.
// This module never changes a scorecard and never invents a number: it MEASURES the mapped holes and asks whether the
// whole set of mapped holes plausibly is the set of scorecard holes, hole for hole, one-to-one.
//
//  measureHole   geodesic tee->green (straight), distance along the mapped centerline (dogleg-aware), every mapped
//                tee box's distance, bearing, and how much the centerline bends.
//  holeFit       how well ONE mapped hole fits ONE scorecard hole: a cost 0..1 plus the evidence behind it. A
//                straight-line or centerline length is not the printed yardage (doglegs, several tees, approximate
//                mapping), so the accepted band is wide and built from the card's whole tee range.
//  assocReport   the whole course at once: cost of the mapping as stored (by hole number), the best one-to-one
//                assignment (Hungarian), and what kind of error explains the difference — wrong course, a shifted or
//                reversed numbering, swapped holes, duplicates, missing holes. Insufficient evidence is reported as
//                such ("unknown"), never as "ok".
//
// Nothing here assigns hole numbers from yardage or par alone: a suggestion is only ever a suggestion for an
// administrator, and it is only offered when the stored numbering clearly fails and another one clearly fits.

import { holeDoubts } from "./holeShapes.ts";
export type LL = [number, number]; // [lat, lng]
export type CardHole = { num: number; par?: number | null; yards?: number | null; yardsMin?: number | null; yardsMax?: number | null;
  /** P12R3 — the yardage of every tee for this hole, in the card's tee order (null where a tee prints none). Always YARDS. */
  tees?: (number | null)[];
  /** P12R3 — set when the record DECLARED its unit ("m" rows have already been converted to yards). Absent = not declared. */
  unit?: "m" | "yd" };
/** P12R3 — per-tee association: how the mapped lengths follow ONE tee's yardage sequence (the best-following tee). */
export type TeeFit = { tee: number; n: number; off: number; medianPct: number; scale: number; rho: number | null };
export type CardUnit = { unit: "yd" | "m"; source: "declared" | "inferred" | "assumed" };
export type HoleMeasure = { ref: number | null; straightYds: number | null; lineYds: number | null; teeYds: number[];
  /** P12F — playing distance from EVERY mapped tee box to the green, along the centreline (dogleg-aware; see teePlayYards). Sorted. */
  teeLineYds?: number[]; bearing: number | null; bend: number; osmPar: number | null; hasGreen: boolean; hasTee: boolean;
  /** WCA — the par is a tag of the map source (the hole carries the parser's stamp), not a value taken from a card */ parTag?: boolean };
export type HoleVerdict = "fits" | "loose" | "fails" | "unknown";
export type HoleEvidence = { num: number; ref: number | null; par: number | null; cardMin: number | null; cardMax: number | null; lineYds: number | null; straightYds: number | null; verdict: HoleVerdict; cost: number; notes: string[] };
export type AssocStatus = "ok" | "review" | "mismatch" | "unknown";
export type AssocReport = {
  status: AssocStatus; confidence: number; holes: HoleEvidence[]; issues: string[];
  storedCost: number; bestCost: number; fails: number; measured: number;
  /** P12R3 — best-following tee (null when no tee prints enough yardages) and the unit the card was compared in. */
  perTee?: TeeFit | null; unit?: CardUnit;
  /** P12F — one-tee cards only: the selected tee against the mapped tee positions. */
  selTee?: SelTeeFit;
  /** WCA — the POSITIVE evidence that ties this scorecard to these holes (see assocProof), or null when there is none. */
  proof?: AssocProof | null;
  /** WCA — positively validated: GPS guidance may be shown from this map without a person's verification. */
  validated?: boolean;
  /** the card holes in conflict, kept back while the others validate the map (see assocReport) */
  apart?: number[];
  suggestion: null | { kind: "shift" | "reverse" | "swap" | "permutation"; detail: string; mapping: { ref: number; num: number }[] };
};

const R = 6371000, RAD = Math.PI / 180, M2Y = 1.0936133;
export function geoMeters(a: LL, b: LL): number {
  const dLat = (b[0] - a[0]) * RAD, dLng = (b[1] - a[1]) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * RAD) * Math.cos(b[0] * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
export const geoYards = (a: LL, b: LL) => geoMeters(a, b) * M2Y;
export function bearingDeg(a: LL, b: LL): number {
  const y = Math.sin((b[1] - a[1]) * RAD) * Math.cos(b[0] * RAD);
  const x = Math.cos(a[0] * RAD) * Math.sin(b[0] * RAD) - Math.sin(a[0] * RAD) * Math.cos(b[0] * RAD) * Math.cos((b[1] - a[1]) * RAD);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}
const isLL = (p: any): p is LL => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180;
const centroid = (poly: any): LL | null => {
  if (!Array.isArray(poly) || !poly.length) return null; let la = 0, ln = 0, n = 0;
  for (const p of poly) if (isLL(p)) { la += p[0]; ln += p[1]; n++; }
  return n ? [la / n, ln / n] : null;
};

/** P12F — the distance a hole PLAYS from one tee position: along the mapped centreline, not as the crow flies.
 *  The position is projected onto the centreline; play runs from the position to the next centreline point after that
 *  projection and then along the line to the green centre. A tee behind the start of the line adds its own run-up; a
 *  forward tee placed beside the fairway joins the line where it stands. On a dogleg this follows the bend, so it is
 *  the number a scorecard prints for that tee. Null when the hole has no green or no usable position. Nothing is
 *  derived from a yardage: the position must exist on the map. */
export function teePlayYards(h: any, pos: any): number | null {
  if (!isLL(pos)) return null;
  const line: LL[] = Array.isArray(h?.line) ? h.line.filter(isLL) : [];
  const green: LL | null = isLL(h?.greenC) ? h.greenC : line.length > 1 ? line[line.length - 1] : null;
  if (!green) return null;
  const path: LL[] = line.length >= 2 ? [...line.slice(0, -1), green] : [green];
  if (path.length < 2) return geoYards(pos, green);
  // nearest centreline segment (local flat projection around the position)
  const k = Math.cos(pos[0] * RAD), X = (q: LL) => (q[1] - pos[1]) * 111320 * k, Y = (q: LL) => (q[0] - pos[0]) * 110540;
  let best = Infinity, bi = 0;
  for (let i = 0; i + 1 < path.length; i++) { const ax = X(path[i]), ay = Y(path[i]), dx = X(path[i + 1]) - ax, dy = Y(path[i + 1]) - ay, L2 = dx * dx + dy * dy, t = L2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2)) : 0;
    const d = Math.hypot(ax + t * dx, ay + t * dy); if (d < best - 0.5) { best = d; bi = i; } }
  let d = geoYards(pos, path[bi + 1]); for (let i = bi + 1; i + 1 < path.length; i++) d += geoYards(path[i], path[i + 1]);
  return d;
}
/** Measure one mapped hole (the hole-map storage shape: line, tee, greenC, tees[], green, ref, par). */
export function measureHole(h: any): HoleMeasure {
  const line: LL[] = Array.isArray(h?.line) ? h.line.filter(isLL) : [];
  const tee: LL | null = isLL(h?.tee) ? h.tee : line.length ? line[0] : null;
  const green: LL | null = isLL(h?.greenC) ? h.greenC : line.length > 1 ? line[line.length - 1] : null;
  const straight = tee && green ? geoYards(tee, green) : null;
  // Centerline distance: along the mapped play line, starting at the tee actually stored (an admin may have moved
  // it) and ending at the green centre. With no usable line it is the straight distance.
  let along: number | null = null;
  if (tee && green) {
    if (line.length >= 3) { const mid = line.slice(1, -1); let d = 0, p = tee; for (const q of [...mid, green]) { d += geoYards(p, q); p = q; } along = d; }
    else along = straight;
  }
  const teeYds: number[] = [];
  if (green && Array.isArray(h?.tees)) for (const poly of h.tees) { const c = centroid(poly); if (c) teeYds.push(Math.round(geoYards(c, green))); }
  const teeLineYds: number[] = [];
  if (green && Array.isArray(h?.tees)) for (const poly of h.tees) { const c = centroid(poly); const d = c ? teePlayYards(h, c) : null; if (d != null && d > 0) teeLineYds.push(Math.round(d)); }
  const bend = straight && along && straight > 0 ? Math.max(0, along / straight - 1) : 0;
  const ref = Number.isFinite(Number(h?.ref)) && h?.ref != null ? Number(h.ref) : null;
  const osmPar = Number.isFinite(Number(h?.osmPar ?? h?.par)) && (h?.osmPar ?? h?.par) != null ? Number(h.osmPar ?? h.par) : null;
  return { ref, straightYds: straight == null ? null : Math.round(straight), lineYds: along == null ? null : Math.round(along), teeYds: teeYds.sort((a, b) => a - b), ...(teeLineYds.length ? { teeLineYds: teeLineYds.sort((a, b) => a - b) } : {}),
    bearing: tee && green ? Math.round(bearingDeg(tee, green)) : null, bend: Math.round(bend * 100) / 100, osmPar, hasGreen: isLL(h?.greenC) || (Array.isArray(h?.green) && h.green.length > 0), hasTee: !!tee, ...(osmPar != null && h?.q && typeof h.q === "object" ? { parTag: true } : {}) };
}

/** The card's yardage range for a hole across every tee that prints one. */
export function cardRange(c: CardHole): { min: number | null; max: number | null } {
  const v = [c.yardsMin, c.yardsMax, c.yards].map(Number).filter((x) => Number.isFinite(x) && x > 0);
  return v.length ? { min: Math.min(...v), max: Math.max(...v) } : { min: null, max: null };
}
/** P12R3 — a unit a record (or one of its tees) DECLARES for its distances: "m", "yd" or null when it says nothing. */
export function declaredUnit(x: any): "m" | "yd" | null {
  const v = String(x?.unit ?? x?.units ?? x?.yardageUnit ?? x?.distanceUnit ?? x?.lengthUnit ?? "").trim().toLowerCase();
  if (!v) return null;
  if (/^(m|mt|mtr|met(er|re)s?|metric)$/.test(v)) return "m";
  if (/^(y|yd|yds|yards?|imperial)$/.test(v)) return "yd";
  return null;
}
/** Build per-hole card rows (par + yardage range over all tees) from a catalog record's holes/tees.
 *  P12R3 — every row also carries each tee's own number (`tees`, in tee order) for per-tee association, and distances
 *  are ALWAYS returned in yards: a record or tee that declares metres (opt.unit / tee.unit) is converted here and its
 *  rows are stamped unit "m"; a declared "yd" is stamped "yd"; nothing declared = no stamp (assocReport then checks the
 *  unit against the mapped lengths and reports what it concluded as an inference). */
export function cardFromRecord(holes: any[], tees?: any[] | null, opt?: { unit?: string | null }): CardHole[] {
  const out = new Map<number, CardHole>();
  const recUnit = declaredUnit({ unit: opt?.unit });
  const teeList = (Array.isArray(tees) ? tees : []).filter((t) => Array.isArray(t?.holes) && t.holes.length);
  // tee vectors: every tee with holes; a record with no tee list has one implicit tee (its own holes)
  const vecs: { holes: any[]; unit: "m" | "yd" | null }[] = teeList.length ? teeList.map((t) => ({ holes: t.holes, unit: declaredUnit(t) || recUnit })) : [{ holes: Array.isArray(holes) ? holes : [], unit: recUnit }];
  const conv = (y: number, u: "m" | "yd" | null) => (u === "m" ? Math.round(y * M2Y) : y);
  const add = (h: any, u: "m" | "yd" | null, ti: number) => {
    const num = Number(h?.num); if (!Number.isInteger(num) || num < 1) return;
    const row = out.get(num) || { num, par: null, yardsMin: null, yardsMax: null };
    const par = Number(h?.par); if (row.par == null && Number.isInteger(par) && par >= 3 && par <= 6) row.par = par;
    const y0 = Number(h?.yards);
    if (Number.isFinite(y0) && y0 > 0) { const y = conv(y0, u); row.yardsMin = row.yardsMin == null ? y : Math.min(row.yardsMin, y); row.yardsMax = row.yardsMax == null ? y : Math.max(row.yardsMax, y);
      if (ti >= 0) { if (!row.tees) row.tees = []; while (row.tees.length <= ti) row.tees.push(null); if (row.tees[ti] == null) row.tees[ti] = y; } }
    if (u && !row.unit) row.unit = u;
    out.set(num, row);
  };
  (Array.isArray(holes) ? holes : []).forEach((h) => add(h, recUnit, teeList.length ? -1 : 0));
  vecs.forEach((v, ti) => { if (teeList.length) v.holes.forEach((h) => add(h, v.unit, ti)); });
  const rows = [...out.values()].sort((a, b) => a.num - b.num);
  const nT = Math.max(0, ...rows.map((r) => (r.tees ? r.tees.length : 0)));
  for (const r of rows) if (nT) { if (!r.tees) r.tees = []; while (r.tees.length < nT) r.tees.push(null); }
  return rows;
}

// Length a hole of a given par can plausibly play, in yards, over every tee from the most forward to the tips. Wide on
// purpose: these bounds only catch a hole that cannot be that par at all (a 130-yard "par 4", a 320-yard "par 5").
const PAR_BAND: Record<number, [number, number]> = { 3: [50, 300], 4: [185, 560], 5: [345, 720], 6: [500, 900] };

/** P12R3 (review) — rows for a card that prints ONE yardage per hole: the tee the golfer selected (all a device or a
 *  round knows). The mapped line is usually drawn from the back tee, so a forward tee of the RIGHT course is far shorter
 *  than it: that single number is a FLOOR for the mapped length (the hole cannot be much shorter than the tee played),
 *  and the ceiling is whatever the hole's par allows. The yardage sequence still feeds the per-tee wrong-course test. */
export function selectedTeeRows(card: { num: number; par?: number | null; yards?: number | null }[] | null | undefined): CardHole[] {
  return (Array.isArray(card) ? card : []).filter((h) => Number.isInteger(Number(h?.num))).map((h) => {
    const y = Number(h.yards) > 0 ? Number(h.yards) : null, par = Number.isInteger(Number(h.par)) ? Number(h.par) : null, top = par != null && PAR_BAND[par] ? PAR_BAND[par][1] : null;
    return y != null && top != null ? { num: Number(h.num), par, yardsMin: Math.floor((y * 0.7) / 0.82), yardsMax: Math.max(y, Math.floor((top - 25) / 1.12)), tees: [y] } : { num: Number(h.num), par, yards: y, tees: [y] };
  });
}

/** P13 — a scorecard row can contradict ITSELF: "par 5, 170 yds" is a wrong par (or a wrong yardage), and says nothing
 *  about whether the map is right. Such a row's par is not used as evidence against the map (its yardage still is, and
 *  the row is reported as a scorecard question). When a third of the rows or more contradict themselves the card as a
 *  whole is not readable that way and is left as it is. A card that prints par 4 on every one of nine holes or more is a
 *  provider's placeholder: it states no pars. Nothing here changes a scorecard. */
export function cardParDoubts(rows: CardHole[]): { doubt: number[]; placeholder: boolean } {
  const placeholder = rows.length >= 9 && rows.every((r) => Number(r.par) === 4);
  const doubt: number[] = [];
  if (!placeholder) for (const r of rows) { const b = PAR_BAND[Number(r.par)], ys = (r.tees || []).map(Number).filter((y) => y > 0), top = ys.length ? Math.max(...ys) : r.yards != null && r.yardsMin == null ? Number(r.yards) : r.yardsMax != null && r.yardsMin !== undefined && !r.tees ? Number(r.yardsMax) : NaN;
    if (b && top > 0 && (top < b[0] || top > b[1])) doubt.push(Number(r.num)); }
  return { doubt: doubt.length * 3 >= rows.length ? [] : doubt, placeholder };
}
const readablePars = (rows: CardHole[]): CardHole[] => { const d = cardParDoubts(rows); return d.placeholder ? rows.map((r) => ({ ...r, par: null })) : d.doubt.length ? rows.map((r) => (d.doubt.includes(Number(r.num)) ? { ...r, par: null } : r)) : rows; };

/** Fit of one mapped hole to one scorecard hole. cost 0 (fits) .. 1 (cannot be this hole). */
export function holeFit(card: CardHole, m: HoleMeasure): { cost: number; verdict: HoleVerdict; notes: string[] } {
  const notes: string[] = [];
  const L = m.lineYds ?? m.straightYds;
  if (L == null || !(L > 0)) return { cost: 0.5, verdict: "unknown", notes: ["hole is not measurable (no tee or green)"] };
  const { min, max } = cardRange(card);
  let cost = 0, judged = false;
  if (min != null && max != null) {
    judged = true;
    // The mapped line usually starts near the back tee but may start at any tee, and a mapped position is approximate:
    // accept from 18% under the most forward tee to 12% over the longest, plus a 25-yard mapping allowance.
    // When the card prints ONE yardage for the hole we do not know which tee it is: the mapped line (drawn from the
    // tips) can be ~40% longer than a forward tee's number (Greywalls 7: 347 forward, 489 mapped), so the band widens.
    const one = min === max;
    const lo = min * (one ? 0.7 : 0.82) - 25, hi = max * (one ? 1.45 : 1.12) + 25;
    if (L < lo) { cost = Math.min(1, (lo - L) / Math.max(60, min * 0.35)); notes.push(`mapped ${Math.round(L)} yds is short of the card's ${min}${max !== min ? "–" + max : ""}`); }
    else if (L > hi) { cost = Math.min(1, (L - hi) / Math.max(60, max * 0.35)); notes.push(`mapped ${Math.round(L)} yds is long for the card's ${min}${max !== min ? "–" + max : ""}`); }
  }
  const par = Number(card.par);
  if (PAR_BAND[par]) {
    judged = true; const [lo, hi] = PAR_BAND[par];
    if (L < lo) { cost = Math.max(cost, Math.min(1, 0.55 + (lo - L) / 200)); notes.push(`${Math.round(L)} yds is too short for a par ${par}`); }
    else if (L > hi) { cost = Math.max(cost, Math.min(1, 0.55 + (L - hi) / 200)); notes.push(`${Math.round(L)} yds is too long for a par ${par}`); }
  }
  // An OSM par tag is weak, independent evidence: disagreement alone never fails a hole.
  if (m.osmPar != null && PAR_BAND[par] && m.osmPar !== par) { cost = Math.min(1, cost + 0.12); notes.push(`OSM tags par ${m.osmPar}; the card says ${par}`); }
  if (!judged) return { cost: 0.5, verdict: "unknown", notes: ["the card has no par or yardage for this hole"] };
  return { cost: Math.round(cost * 1000) / 1000, verdict: cost >= 0.5 ? "fails" : cost >= 0.2 ? "loose" : "fits", notes };
}

// Minimum-cost one-to-one assignment (Hungarian, O(n^3)); rows = card holes, cols = mapped holes, square matrix.
function hungarian(cost: number[][]): number[] {
  const n = cost.length; const u = new Array(n + 1).fill(0), v = new Array(n + 1).fill(0), p = new Array(n + 1).fill(0), way = new Array(n + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    p[0] = i; let j0 = 0; const minv = new Array(n + 1).fill(Infinity), used = new Array(n + 1).fill(false);
    do {
      used[j0] = true; const i0 = p[j0]; let delta = Infinity, j1 = 0;
      for (let j = 1; j <= n; j++) if (!used[j]) { const cur = cost[i0 - 1][j - 1] - u[i0] - v[j]; if (cur < minv[j]) { minv[j] = cur; way[j] = j0; } if (minv[j] < delta) { delta = minv[j]; j1 = j; } }
      for (let j = 0; j <= n; j++) if (used[j]) { u[p[j]] += delta; v[j] -= delta; } else minv[j] -= delta;
      j0 = j1;
    } while (p[j0] !== 0);
    do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
  }
  const rowToCol = new Array(n).fill(-1); for (let j = 1; j <= n; j++) if (p[j] > 0) rowToCol[p[j] - 1] = j - 1;
  return rowToCol;
}

// ---- P12R3: per-tee association + unit ----
const medianOf = (a: number[]) => { const b = [...a].sort((x, y) => x - y); return b.length ? (b.length % 2 ? b[(b.length - 1) / 2] : (b[b.length / 2 - 1] + b[b.length / 2]) / 2) : NaN; };
function spearman(x: number[], y: number[]): number | null {
  const n = x.length; if (n < 4) return null;
  const rank = (v: number[]) => { const o = v.map((val, i) => ({ val, i })).sort((a, b) => a.val - b.val); const r = new Array(n).fill(0); for (let i = 0; i < n;) { let j = i; while (j + 1 < n && o[j + 1].val === o[i].val) j++; for (let k = i; k <= j; k++) r[o[k].i] = (i + j) / 2 + 1; i = j + 1; } return r; };
  const rx = rank(x), ry = rank(y), mx = (n + 1) / 2; let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (rx[i] - mx) * (ry[i] - mx); sxx += (rx[i] - mx) ** 2; syy += (ry[i] - mx) ** 2; }
  return sxx > 0 && syy > 0 ? Math.round((sxy / Math.sqrt(sxx * syy)) * 100) / 100 : null;
}
/** Each tee's yardage sequence over the card rows. A card with one printed yardage per hole is one tee. */
function teeVectors(rows: CardHole[]): (number | null)[][] {
  const nT = Math.max(0, ...rows.map((r) => (Array.isArray(r.tees) ? r.tees.length : 0)));
  if (nT) return Array.from({ length: nT }, (_, t) => rows.map((r) => { const v = Number(r.tees?.[t]); return Number.isFinite(v) && v > 0 ? v : null; }));
  const one = rows.map((r) => { const g = cardRange(r); return g.min != null && g.min === g.max ? g.max : null; });
  return one.filter((v) => v != null).length >= 3 && rows.every((r) => { const g = cardRange(r); return g.min === g.max; }) ? [one] : [];
}
/**
 * Per-tee association. A scorecard is not a bag of ranges: each tee is a SEQUENCE of 9/18 numbers, and the mapped
 * centerlines of the right course follow one of those sequences hole after hole (the tee the mapper drew from), up to a
 * small common scale. Another course's holes follow none of them. For every tee with enough yardages:
 *   scale     the median mapped/card ratio, bounded (0.92-1.08; wider when the card prints a single tee, whose
 *             relation to the drawn tee is unknown)
 *   off       holes whose mapped length is not within max(25 yds, 10%) of scale x that tee's yardage
 *   medianPct the median relative difference; rho = Spearman rank correlation of the two sequences
 * Lengths only: par is never derived from any of this.
 */
export function teeFits(lengths: (number | null)[], rows: CardHole[]): TeeFit[] {
  const vecs = teeVectors(rows); const single = vecs.length === 1; const out: TeeFit[] = [];
  vecs.forEach((v, t) => {
    const L: number[] = [], Y: number[] = [];
    for (let i = 0; i < rows.length; i++) { const l = lengths[i], y = v[i]; if (l != null && l > 0 && y != null && y > 0) { L.push(l); Y.push(y); } }
    if (L.length < Math.max(6, Math.ceil(rows.length * 0.6))) return;
    const scale = Math.min(single ? 1.45 : 1.08, Math.max(single ? 0.85 : 0.92, medianOf(L.map((l, i) => l / Y[i]))));
    const rel = L.map((l, i) => Math.abs(l - scale * Y[i]) / (scale * Y[i]));
    const off = L.filter((l, i) => Math.abs(l - scale * Y[i]) > Math.max(25, 0.1 * scale * Y[i])).length;
    out.push({ tee: t, n: L.length, off, medianPct: Math.round(medianOf(rel) * 1000) / 10, scale: Math.round(scale * 1000) / 1000, rho: spearman(L, Y) });
  });
  return out;
}
const bestTee = (f: TeeFit[]): TeeFit | null => (f.length ? [...f].sort((a, b) => a.off / a.n - b.off / b.n || a.medianPct - b.medianPct)[0] : null);
/** Does a tee say "these are not this card's holes"? BOTH signals must agree: the offsets (40% of the compared holes
 *  off; half for a single-tee card; never on fewer than 4 holes) AND the shape (rank correlation below 0.65). A
 *  forward tee of the RIGHT course misses the offsets — the mapper drew from the back tee and a forward tee is not a
 *  fixed fraction of it — but it still rises and falls with the mapped lengths, so it is not a mismatch. */
export const TEE_UNFOLLOWED = 0.3;
export const ONE_TEE_FEW = 12;
export const teeMismatch = (t: TeeFit | null | undefined, single = false) => !!t && t.off >= Math.max(4, Math.ceil(t.n * (single ? 0.5 : 0.4))) && (t.rho == null || t.rho < 0.65);
/**
 * The unit an UNDECLARED card is printed in, judged against the mapped lengths: metres when the longest tee's numbers
 * are consistently ~8.6% smaller than the mapped yards (ratio 1.07-1.12 with little spread). This is an inference and
 * is reported as one; a declared unit always wins and nothing is assumed silently.
 */
export function inferCardUnit(lengths: (number | null)[], rows: CardHole[]): CardUnit {
  const declared = rows.find((r) => r.unit === "m" || r.unit === "yd");
  if (declared) return { unit: declared.unit as "m" | "yd", source: "declared" };
  const vecs = teeVectors(rows); if (!vecs.length) return { unit: "yd", source: "assumed" };
  const sum = (v: (number | null)[]) => v.reduce((a: number, b) => a + (b || 0), 0);
  const longest = [...vecs].sort((a, b) => sum(b) - sum(a))[0]; const ratios: number[] = [];
  for (let i = 0; i < rows.length; i++) { const l = lengths[i], y = longest[i]; if (l != null && l > 0 && y != null && y > 0) ratios.push(l / y); }
  if (ratios.length < 6) return { unit: "yd", source: "assumed" };
  const r = medianOf(ratios), mad = medianOf(ratios.map((x) => Math.abs(x / r - 1)));
  // P12R3 (review) — a unit error is ONE constant factor on every hole; ordinary tee spacing is not (the second tee of
  // a yards card is ~6-9% shorter than the mapped back-tee lines on average, but by a different fraction on each
  // hole). So the ratio must also be tight hole by hole: little spread, and at most a fifth of the holes more than
  // 5% from it. Official yard cards without their back tee fail this; a card that fails it is compared as printed.
  const wide = ratios.filter((x) => Math.abs(x / r - 1) > 0.05).length;
  return r >= 1.07 && r <= 1.12 && mad <= 0.02 && wide <= Math.max(1, Math.floor(ratios.length * 0.2)) ? { unit: "m", source: "inferred" } : { unit: "yd", source: "assumed" };
}
const rowsToYards = (rows: CardHole[]): CardHole[] => rows.map((r) => { const c = (v: any) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v) * M2Y) : v);
  return { ...r, yards: c(r.yards), yardsMin: c(r.yardsMin), yardsMax: c(r.yardsMax), ...(r.tees ? { tees: r.tees.map((v) => (v == null ? null : c(v))) } : {}) }; });

type AssocOpt = { /** the hole numbers were inferred from this same card (inferNumbering) */ numberedFromCard?: boolean; /** QA4 — the caller holds identity evidence for this map and this catalog course (identityEvidence) */ identity?: Identity };
/** The holes on which the scorecard contradicts ITSELF: on half or more of the tees it prints, the yardage is not one a
 *  hole of that par can have (par 4 at 160 beside par 3 at 315: two rows of a source card swapped). Read from the card
 *  alone, never from a map. */
export function cardSelfFaults(rows: CardHole[]): number[] {
  const vecs = teeVectors(rows);
  return rows.filter((c, i) => { const b = PAR_BAND[Number(c.par)], ys = vecs.map((v) => v[i]).filter((y): y is number => y != null && y > 0); const off = b ? ys.filter((y) => y < b[0] || y > b[1]).length : 0; return off > 0 && off * 2 >= ys.length; }).map((c) => Number(c.num));
}
/** HOLE BY HOLE — the fewest holes that must prove the map by themselves, and how many may be set apart (a quarter). */
export const APART_MIN_REST = 9, APART_MAX_SHARE = 0.25, APART_MEDIAN = 2, APART_TEES = 2.5;
/** Validate a whole mapped course against a whole scorecard. `card` is the played layout's holes, in play order.
 *
 *  Owner's ruling (2027-01-01): a few conflicting holes must not take the map of a whole course away when the others are
 *  safely identified. When the card as a whole does not validate the map, the holes in conflict are set apart: the ones
 *  the card contradicts itself on, the ones that fail their row, and the ones whose numbers look exchanged. If at most a
 *  quarter of the card is set apart and ALL the others (at least APART_MIN_REST) pass the full test by themselves, the
 *  map is this course's: those holes are shown and the conflicting ones are kept back for a person (`apart`,
 *  holesToHold). Setting holes apart gives a wrong card a second chance, so only the two strongest proofs count here:
 *  several printed tees on several mapped tees, or a tee that is the mapped centreline. And the
 *  mapped lengths must follow one printed tee closely: at most one hole off, a median difference of at most
 *  APART_MEDIAN (2%) unless APART_TEES (2.5) printed tees a hole are mapped tees (wrong cards: at most 2.2). (Measured: without these limits 23 of some 19,000 other courses' cards, re-ordered to this map's
 *  pars, were shown against 3 before.) Name and place are never enough here. */
export function assocReport(mapHoles: any[], card: CardHole[], opt?: AssocOpt): AssocReport {
  const whole = judgeCourse(mapHoles, card, opt);
  if (whole.validated || opt?.numberedFromCard || whole.measured < APART_MIN_REST) return whole;
  const rows = (card || []).filter((c) => c && Number.isFinite(Number(c.num))), ms = (mapHoles || []).map(measureHole);
  // a mapped hole without a number is nobody's: it is left aside (no hole of the card shows it), as are numbers mapped twice and rows with no mapped hole
  const refs = ms.map((m) => m.ref), noNum = refs.filter((x) => x == null).length, twice = refs.filter((x, i) => x != null && refs.indexOf(x) !== i) as number[], none = rows.map((c) => Number(c.num)).filter((n) => !refs.includes(n));
  const conf = parTagConflicts(ms, rows); if (conf.against.length > parTagSlack(conf.tagged)) return whole; // the map's own pars say it is another course
  const yards = whole.unit?.source === "inferred" && whole.unit.unit === "m" ? rowsToYards(rows) : rows, faults = cardSelfFaults(yards);
  const fails = whole.holes.filter((h) => h.verdict === "fails").map((h) => h.num), moved: number[] = [];
  // numbers that look exchanged: a chain of renumbered holes counts when one of them fails its row and the card does not
  // contradict itself on any of them (then the card's rows are the exchanged ones, and the chain says nothing of the map)
  const next = new Map((whole.suggestion?.mapping || []).map((x) => [x.num, x.ref]));
  for (const n of fails) { const chain: number[] = []; for (let k: number | undefined = n; k != null && next.has(k) && !chain.includes(k); k = next.get(k)) chain.push(k); if (!chain.some((k) => faults.includes(k))) moved.push(...chain); }
  const out = new Set([...faults, ...fails, ...moved, ...twice, ...none]);
  if (!(out.size + noNum) || Math.max(out.size, noNum) > rows.length * APART_MAX_SHARE || rows.length - out.size < APART_MIN_REST) return whole;
  const rest = judgeCourse((mapHoles || []).filter((_h, i) => refs[i] != null && !out.has(refs[i] as number)), rows.filter((c) => !out.has(Number(c.num))));
  if (rest.status !== "ok" || !rest.proof || !(rest.proof.kind === "tee-line" || (rest.proof.kind === "tee-positions" && rest.proof.tee == null))) return whole;
  if (!rest.perTee || rest.perTee.off > 1 || !(rest.perTee.medianPct <= APART_MEDIAN || (rest.proof.kind === "tee-positions" && rest.proof.hit >= rest.proof.of * APART_TEES))) return whole;
  // a card fault is a question about the card: its hole stays on the map when the map states the same par and the row does not fail
  const tag = new Map(ms.map((m) => [m.ref, m.parTag === true ? m.osmPar : null])), par = new Map(rows.map((c) => [Number(c.num), Number(c.par)]));
  const apart = [...out].filter((n) => !none.includes(n)).filter((n) => twice.includes(n) || fails.includes(n) || moved.includes(n) || tag.get(n) !== par.get(n)).sort((a, b) => a - b);
  const list = (a: number[]) => `hole${a.length > 1 ? "s" : ""} ${a.join(", ")}`;
  const note = apart.length ? `${list(apart)} ${apart.length > 1 ? "do" : "does"} not agree with the scorecard and ${apart.length > 1 ? "are" : "is"} kept back; the other holes match it` : "the other holes match the scorecard";
  return { ...whole, status: "review", validated: true, proof: rest.proof, apart, issues: [...whole.issues.filter((x) => !/cannot be the scorecard hole with the same number|do not follow any tee's yardage|no tee of the scorecard is|awaits verification$|does not confirm the map$/.test(x)), note] };
}
function judgeCourse(mapHoles: any[], card: CardHole[], opt?: AssocOpt): AssocReport {
  let cardRows = (Array.isArray(card) ? card : []).filter((c) => Number.isInteger(Number(c?.num)));
  const ms = (Array.isArray(mapHoles) ? mapHoles : []).map(measureHole);
  const issues: string[] = [];
  // P12R3 — unit. A declared unit was applied when the rows were built; an undeclared card is checked against the
  // mapped lengths, and a metric card is compared in yards from here on (reported as an inference, never silent).
  const lenOf = (rows: CardHole[]) => rows.map((c) => { const m = ms.find((x) => x.ref === Number(c.num)); return m ? (m.lineYds ?? m.straightYds) : null; });
  const unit = inferCardUnit(lenOf(cardRows), cardRows);
  if (unit.source === "inferred" && unit.unit === "m") { cardRows = rowsToYards(cardRows); issues.push("the card's distances look like metres (inferred from the mapped lengths; the record declares no unit) and were compared as metres"); }
  const doubts = cardParDoubts(cardRows); const shownPar = new Map(cardRows.map((c) => [Number(c.num), Number.isInteger(Number(c.par)) && c.par != null ? Number(c.par) : null]));
  if (doubts.placeholder) issues.push("the scorecard says par 4 on every hole (a placeholder): its pars were not used"); else if (doubts.doubt.length) issues.push(`the scorecard's own par and yardage disagree on hole${doubts.doubt.length > 1 ? "s" : ""} ${doubts.doubt.join(", ")}: check the scorecard`);
  cardRows = readablePars(cardRows);
  const empty = (status: AssocStatus, why: string): AssocReport => ({ status, confidence: 0, holes: [], issues: [why], storedCost: 0, bestCost: 0, fails: 0, measured: 0, perTee: null, unit, suggestion: null });
  if (!cardRows.length) return empty("unknown", "no scorecard to compare against");
  if (!ms.length) return empty("unknown", "no mapped holes");

  // One-to-one: duplicate or missing hole numbers in the map are structural findings in their own right.
  const byRef = new Map<number, HoleMeasure[]>();
  for (const m of ms) if (m.ref != null) { const a = byRef.get(m.ref) || []; a.push(m); byRef.set(m.ref, a); }
  const dups = [...byRef.entries()].filter(([, a]) => a.length > 1).map(([r]) => r);
  if (dups.length) issues.push(`duplicate mapped hole number${dups.length > 1 ? "s" : ""}: ${dups.sort((a, b) => a - b).join(", ")}`);
  const unnumbered = ms.filter((m) => m.ref == null).length;
  if (unnumbered) issues.push(`${unnumbered} mapped hole${unnumbered > 1 ? "s have" : " has"} no hole number`);
  const missing = cardRows.filter((c) => !byRef.has(Number(c.num))).map((c) => Number(c.num));
  if (missing.length) issues.push(`no mapped hole for card hole${missing.length > 1 ? "s" : ""} ${missing.join(", ")}`);

  // The mapping as stored: card hole N <- the mapped hole numbered N.
  const holes: HoleEvidence[] = cardRows.map((c) => {
    const m = (byRef.get(Number(c.num)) || [])[0]; const r = cardRange(c); const par = shownPar.get(Number(c.num)) ?? null;
    if (!m) return { num: Number(c.num), ref: null, par, cardMin: r.min, cardMax: r.max, lineYds: null, straightYds: null, verdict: "unknown" as HoleVerdict, cost: 0.5, notes: ["not mapped"] };
    const f = holeFit(c, m);
    return { num: Number(c.num), ref: m.ref, par, cardMin: r.min, cardMax: r.max, lineYds: m.lineYds, straightYds: m.straightYds, verdict: f.verdict, cost: f.cost, notes: f.notes };
  });
  const judged = holes.filter((h) => h.verdict !== "unknown");
  const fails = holes.filter((h) => h.verdict === "fails").length, loose = holes.filter((h) => h.verdict === "loose").length;
  const storedCost = judged.length ? judged.reduce((s, h) => s + h.cost, 0) / judged.length : 0;

  // The best one-to-one assignment of the mapped holes that have a number onto the card holes.
  const cols = ms.filter((m) => m.ref != null && (m.lineYds ?? m.straightYds) != null);
  let bestCost = storedCost; let suggestion: AssocReport["suggestion"] = null;
  if (cols.length >= 3 && cardRows.length >= 3) {
    const n = Math.max(cardRows.length, cols.length);
    const C: number[][] = []; for (let i = 0; i < n; i++) { C.push([]); for (let j = 0; j < n; j++) C[i].push(i < cardRows.length && j < cols.length ? holeFit(cardRows[i], cols[j]).cost : 0.5); }
    const asg = hungarian(C); let tot = 0, cnt = 0; let mapping: { ref: number; num: number }[] = [];
    for (let i = 0; i < cardRows.length; i++) { const j = asg[i]; if (j >= 0 && j < cols.length) { tot += C[i][j]; cnt++; mapping.push({ ref: cols[j].ref as number, num: Number(cardRows[i].num) }); } }
    bestCost = cnt ? tot / cnt : storedCost;
    // Many assignments tie when the card has little yardage (every par 3 "fits" every par-3 slot), so the optimum
    // itself is arbitrary. The SIMPLEST explanation that is as good as the optimum is preferred: one swap, two swaps,
    // a shift, a reversal; only then a general permutation (which keeps every hole it can in place).
    const colOf = new Map<number, number>(); cols.forEach((m, j) => { if (!colOf.has(m.ref as number)) colOf.set(m.ref as number, j); });
    const numsAll = cardRows.map((c) => Number(c.num)), nR = cardRows.length;
    const costOf = (f: (num: number, i: number) => number): number | null => { let t = 0; for (let i = 0; i < nR; i++) { const j = colOf.get(f(numsAll[i], i)); if (j == null) return null; t += C[i][j]; } return t; };
    const structured = cols.length === nR && colOf.size === nR && numsAll.every((x) => colOf.has(x));
    if (structured && cnt === nR) {
      const tol = tot + 0.05; let pick: ((num: number, i: number) => number) | null = null;
      const swapF = (pairs: [number, number][]) => (num: number) => { for (const [a, b] of pairs) { if (num === a) return b; if (num === b) return a; } return num; };
      const gain: { p: [number, number]; t: number }[] = [];
      for (let a = 0; a < nR && !pick; a++) for (let b = a + 1; b < nR; b++) { const f = swapF([[numsAll[a], numsAll[b]]]); const t = costOf(f); if (t == null) continue; if (t <= tol) { pick = f; break; } gain.push({ p: [numsAll[a], numsAll[b]], t }); }
      if (!pick) { gain.sort((x, y) => x.t - y.t); const top = gain.slice(0, 12);
        for (let a = 0; a < top.length && !pick; a++) for (let b = a + 1; b < top.length; b++) { const A = top[a].p, B = top[b].p; if (A[0] === B[0] || A[0] === B[1] || A[1] === B[0] || A[1] === B[1]) continue; const f = swapF([A, B]); const t = costOf(f); if (t != null && t <= tol) { pick = f; break; } } }
      for (let k = 1; k < nR && !pick; k++) { const f = (_: number, i: number) => numsAll[(i + k) % nR]; const t = costOf(f); if (t != null && t <= tol) pick = f; }
      if (!pick) { const f = (_: number, i: number) => numsAll[nR - 1 - i]; const t = costOf(f); if (t != null && t <= tol) pick = f; }
      if (pick) mapping = numsAll.map((num, i) => ({ ref: pick!(num, i), num }));
      else { const A2 = C.map((r, i) => r.map((v, j) => (cols[j] && cols[j].ref === numsAll[i] ? v - 0.03 : v))); const a2 = hungarian(A2); mapping = numsAll.map((num, i) => ({ ref: cols[a2[i]].ref as number, num })); }
    }
    // Offer another numbering only when the stored one clearly fails (a wrong number always breaks at least two
    // holes) and the alternative clearly fits.
    const moved = mapping.filter((x) => x.ref !== x.num);
    // (compared on TOTAL cost: two swapped holes on an otherwise perfect 18 barely move the mean)
    if (fails >= 2 && moved.length && (storedCost - bestCost) * Math.max(1, judged.length) >= 0.5 && bestCost < 0.12) {
      const nH = cardRows.length; const nums = cardRows.map((c) => Number(c.num));
      const allShift = (k: number) => mapping.every((x) => nums[(nums.indexOf(x.num) + k + nH) % nH] === x.ref);
      let kind: "shift" | "reverse" | "swap" | "permutation" = "permutation", detail = `${moved.length} holes would be renumbered`;
      for (let k = 1; k < nH && kind === "permutation"; k++) if (allShift(k)) { kind = "shift"; detail = `the mapped numbering is shifted by ${k <= nH / 2 ? k : k - nH}`; }
      if (kind === "permutation" && mapping.every((x) => nums[nH - 1 - nums.indexOf(x.num)] === x.ref)) { kind = "reverse"; detail = "the mapped numbering runs in reverse"; }
      if (kind === "permutation" && moved.length % 2 === 0 && moved.every((x) => moved.some((y) => y.ref === x.num && y.num === x.ref))) { kind = "swap"; detail = `swapped: ${moved.filter((x) => x.ref < x.num).map((x) => `${x.ref}↔${x.num}`).join(", ")}`; }
      suggestion = { kind, detail, mapping: moved };
      issues.push(`hole numbering looks wrong: ${detail}`);
    }
  }

  // Classification. "mismatch" = this geometry cannot be this scorecard as numbered (wrong course, or wrong numbers).
  const nJ = judged.length;
  // P12R3 — per-tee association (see teeFits): the all-tee RANGE is wide (it reaches from the family tee to the tips),
  // so a neighbouring course can fail as few as 2 of 18 holes on it; against the best-following single tee it fails most.
  // The card is another course's only when NO tee is followed (every tee fails on offsets and on shape).
  const tf = teeFits(lenOf(cardRows), cardRows); const perTee = bestTee(tf); const oneTee = teeVectors(cardRows).length === 1;
  // P12F — a ONE-tee card (the tee the golfer selected) is judged against the tee positions that are MAPPED, not only
  // against the centreline drawn from the tips (see selectedTeeFit). Two findings excuse the sequence test, neither
  // weakens a wrong-course verdict that rests on a hole failing its par:
  //   follows     the selected tee's yardage is the playing distance of a mapped tee box on at least 8 holes and on
  //               80% of the holes where a mapped box could be compared: positive evidence, this IS that tee.
  //   farForward  the tee stands far in front of everything mapped on nearly every hole (a family / junior tee set out
  //               in the fairways). Such a card is not a scaled copy of the hole lengths, so its rise and fall proves
  //               nothing either way; it is judged on par alone, where ONE impossible hole is enough to reject, and it
  //               can never be "ok" (its yardages were not checked).
  const sel = oneTee ? selectedTeeFit(ms, cardRows) : null;
  // REVIEW 1 — what a ONE-tee card can and cannot prove on FEW holes. Measured on the official corpus (every tee, real
  // and scaled 0.5-0.9, with and without tee boxes): on eighteen holes no other course's one-tee card passes, far
  // forward or not; on a nine about 3% do, because nine pars and nine wide yardage bands are met by chance. So below
  // ONE_TEE_FEW (12) holes:
  //   - a far-forward tee has NO yardage evidence, and nine pars alone cannot tell this course from another: it is not
  //     excused, its guidance is withheld (fwdUnproven);
  //   - "ok" needs POSITIVE evidence: the tee's yardage is the playing distance of a mapped tee position (or of the
  //     centreline) on two thirds of the holes. Without it the map is "review": shown, never banked or called validated.
  // And on any number of holes, where tee boxes are mapped on two thirds of them: a yardage that lies among the mapped
  // tee positions and is the distance of NONE of them on 40% of the holes (at least 4) is contradicted by the map
  // (own tees: at most 2 of 9, 3 of 18).
  const few = cardRows.length < ONE_TEE_FEW;
  const fwdOnly = !!sel && sel.farForward && !sel.follows;
  // WCA — POSITIVE evidence (see assocProof). "Not rejected" is not "validated": without a proof the map is never "ok",
  // never banked and its guidance is not shown to golfers. QA4 — par order establishes nothing: a tee set out in the
  // fairways has no yardage that is the distance of anything mapped, so on few holes it is never excused (the map's par
  // tags agreeing with its card is exactly what another course's card can do).
  const proof = assocProof(ms, cardRows, tf, sel, opt?.numberedFromCard ? false : opt?.identity === "person" || opt?.identity === "named" ? opt.identity : opt?.identity === true);
  const parConf = parTagConflicts(ms, cardRows); const parAgainst = parConf.against.length > parTagSlack(parConf.tagged);
  const fwdUnproven = fwdOnly && few && !(proof && proof.kind === "identity");
  const teeContra = !!sel && !sel.follows && sel.boxes >= Math.ceil((sel.n * 2) / 3) && sel.miss >= Math.max(4, Math.ceil(sel.n * 0.4));
  const teeBad = tf.length > 0 && tf.every((t) => teeMismatch(t, oneTee)) && !(sel && (sel.follows || (sel.farForward && (!few || (!!proof && proof.kind === "identity")))));
  const fwdBad = fwdOnly && holes.some((h) => h.verdict === "fails");
  if (teeContra && sel) issues.push(`the scorecard's yardage lies among the mapped tee positions and is the playing distance of none of them on ${sel.miss} of ${sel.n} holes`);
  // P12F — TEE ANCHORING for a card that prints several tees. On the right course at least one printed tee IS the
  // playing distance of the mapped tee positions on most holes (measured on the official corpus: 78-100% of the holes,
  // nine by nine); on another course no tee is (at most 56%). When tee boxes are mapped on two thirds of the holes, no
  // printed tee is anchored on two thirds of them, AND the best-following tee is off on 30% of the holes (at least 3),
  // the two independent signals agree: these are not this card's holes. This is what separates two nine-hole loops
  // whose all-tee ranges happen to overlap. Without mapped tee boxes it says nothing.
  let unanchored = false;
  if (!oneTee && perTee && tf.length) {
    const fits = teeVectors(cardRows).map((v) => selectedTeeFit(ms, cardRows.map((r, i) => ({ num: r.num, par: r.par, tees: [v[i]] }))));
    const usable = fits.filter((f) => f.n >= 6 && f.boxes >= Math.ceil((f.n * 2) / 3));
    unanchored = usable.length > 0 && usable.length === fits.filter((f) => f.n >= 6).length && !usable.some((f) => f.match >= f.n * 0.66) && perTee.off >= Math.max(3, Math.ceil(perTee.n * 0.3));
    if (unanchored) issues.push(`no tee of the scorecard is the playing distance of the mapped tee positions (best: ${Math.max(...usable.map((f) => f.match))} of ${usable[0].n} holes), and ${perTee.off} of ${perTee.n} holes are off the closest tee's yardages`);
  }
  // GAP1(c) — NO TEE IS FOLLOWED. On its own course a multi-tee card has a tee the mapped lengths follow hole after hole:
  // measured on the official corpus (18s and nines, centrelines alone and with tee boxes) the closest tee is off on at
  // most 6% of the holes, against at least 44% for another course's card or the other nine. When EVERY printed tee is
  // off on TEE_UNFOLLOWED (30%) of the compared holes (at least 3) and no mapped tee box anchors a tee either, nothing
  // positive ties this card to these holes: a rank correlation between two sets of nine lengths is not evidence enough
  // (it is how the last wrong nine-hole pairs were accepted on centrelines). Guidance is withheld until a person
  // checks the map; par and yardage are untouched.
  let unfollowed = false;
  if (!oneTee && perTee && tf.length && !teeBad && !unanchored) {
    const anchored = teeVectors(cardRows).map((v) => selectedTeeFit(ms, cardRows.map((r, i) => ({ num: r.num, par: r.par, tees: [v[i]] })))).some((f) => f.n >= 6 && f.boxes >= Math.ceil((f.n * 2) / 3) && f.match >= f.n * 0.66);
    unfollowed = !anchored && tf.every((t) => t.off >= Math.max(3, Math.ceil(t.n * TEE_UNFOLLOWED)));
    if (unfollowed) issues.push(`no tee of the scorecard is followed by the mapped hole lengths (closest: tee ${perTee.tee + 1}, ${perTee.off} of ${perTee.n} holes off) and no mapped tee position anchors one`);
  }
  if (teeBad && perTee) issues.push(`${perTee.off} of ${perTee.n} mapped holes do not follow any tee's yardage sequence (closest: tee ${perTee.tee + 1}, median difference ${perTee.medianPct}%)`);
  const unjudged = holes.filter((h) => h.verdict === "unknown" && h.ref != null).map((h) => h.num);
  if (fwdUnproven) issues.push(`the selected tee stands far forward of every mapped tee and ${cardRows.length} holes of par alone cannot tell this course from another: guidance is withheld until a person checks the map`);
  let status: AssocStatus;
  if (nJ < Math.max(3, Math.ceil(cardRows.length / 3))) { status = "unknown"; issues.push("not enough measurable holes to validate the map"); }
  else if (fails >= Math.max(2, Math.ceil(nJ * 0.2)) || (fails >= 1 && suggestion) || teeBad || fwdBad || fwdUnproven || teeContra || unanchored || unfollowed) status = "mismatch";
  else if (fails >= 1 || loose >= Math.max(2, Math.ceil(nJ * 0.25)) || dups.length || missing.length || unnumbered) status = "review";
  // P12R3 (review) — "ok" is a statement about the WHOLE card: a mapped hole the card says nothing about (no par, no
  // yardage) or that cannot be measured was not checked. More than one such hole is "review" (never banked, never
  // called validated), and the unchecked holes are named.
  else if (unjudged.length > 1) { status = "review"; issues.push(`not checked against the scorecard: hole${unjudged.length > 1 ? "s" : ""} ${unjudged.join(", ")} (the scorecard gives no par or yardage for ${unjudged.length > 1 ? "them" : "it"}, or the mapped hole cannot be measured)`); }
  else if (sel && sel.farForward && !sel.follows) { status = "review"; issues.push("the selected tee stands far forward of every mapped tee: only par could be compared, the yardages were not checked"); }
  else if (sel && few && !sel.follows && sel.match < Math.ceil(sel.n * 0.66)) { status = "review"; issues.push(`the one tee on this scorecard is the playing distance of a mapped tee position on only ${sel.match} of ${sel.n} holes: on ${cardRows.length} holes that does not confirm the map`); }
  // The numbers were chosen to fit this card, so the fit to this card cannot also confirm them: never "ok" (never
  // banked, never called validated) until a person verifies the map.
  else if (opt?.numberedFromCard) { status = "review"; issues.push("the hole numbers were taken from this scorecard: its fit cannot also confirm them"); }
  else if (!proof) { status = "review"; issues.push(parAgainst ? `the map's own par tags disagree with the scorecard on holes ${parConf.against.join(", ")}: the hole map awaits verification` : !teeVectors(cardRows).length ? "the scorecard prints no yardages, and par alone cannot tell this course from another: the hole map awaits verification" : "nothing mapped positively ties this scorecard to these holes (its yardages are not the playing distances of the mapped tee positions or hole lengths; par agreement alone proves nothing): the hole map awaits verification"); }
  else status = "ok";
  // WCA — what may be SHOWN. "ok", or a "review" whose only findings are about single holes (a hole that fails its row or
  // is mapped twice is held by itself; a missing hole has nothing to show) while the card as a whole is positively tied
  // to the ground (a hole that could not be measured has no distance to show, and the proof itself needs most of the
  // holes). Never: numbers taken from this card, or mapped holes with no number.
  const validated = status === "ok" || (status === "review" && !!proof && !opt?.numberedFromCard && !unnumbered)
    // P13 — a scorecard that says nothing that can be compared (a provider's "par 4 everywhere", no yardages) neither
    // confirms nor contradicts: the map stands or falls on its identity, exactly as with no scorecard at all.
    || (status === "unknown" && !judged.length && proof?.kind === "identity" && !opt?.numberedFromCard && !unnumbered && !dups.length);
  if (status === "mismatch" && !suggestion && fails) issues.push(`${fails} of ${nJ} mapped holes cannot be the scorecard hole with the same number (likely another course's or layout's holes)`);
  const yardJudged = holes.filter((h) => h.cardMin != null && h.verdict !== "unknown").length;
  // Confidence: how well it fits, discounted when the only evidence is par (no yardages to compare).
  const confidence = status === "unknown" ? 0 : Math.max(0, Math.min(1, (1 - storedCost * 1.6) * (0.55 + 0.45 * (yardJudged / Math.max(1, cardRows.length))) * (nJ / cardRows.length)));
  return { status, confidence: Math.round(confidence * 100) / 100, holes, issues, storedCost: Math.round(storedCost * 1000) / 1000, bestCost: Math.round(bestCost * 1000) / 1000, fails, measured: nJ, perTee, unit, suggestion, ...(sel ? { selTee: sel } : {}), proof: status === "mismatch" || (status === "unknown" && !validated) ? null : proof, validated };
}

/** WCA / QA4 — POSITIVE VALIDATION. The owner's rulings: a map that was merely not rejected ("review") is not proof that
 *  these are this scorecard's holes and must not give a golfer distances; and PAR ORDER ALONE NEVER ESTABLISHES WHICH
 *  COURSE THIS IS. Two courses can share a par order (1 of 903 nine-hole pairs of the corpus does), and a card whose pars
 *  merely line up with the map's par tags says nothing about the ground. Guidance is shown only on PHYSICAL evidence:
 *  the card's printed yardages are the playing distances measured on THIS map, hole after hole (or a person verified it).
 *
 *  Par is a NECESSARY supporting condition, never a sufficient one: every proof below is refused when the map's own
 *  par tags contradict the card on more than PAR_TAG_SLACK holes (a tag can be wrong: the four official cards disagree
 *  with their own maps on 0, 0, 0 and 3 of 18 holes; two different eighteens of the corpus disagree on at least 5).
 *
 *  The adversary every threshold was measured against (worker/qa4_parorder_test.mjs): another course's REAL holes
 *  re-ordered so that their pars equal this map's par tags hole for hole (so par agrees everywhere and every hole is
 *  the right kind of length), each tee real and scaled to 50-90%, and the other nine of the same facility treated the
 *  same way. Four proofs; `n` is the number of holes compared (at least PROOF_MIN_HOLES and 80% of the card):
 *   tee-positions  (a card that prints several tees, tee boxes mapped) per hole, the printed tees are matched one to
 *                  one with the mapped playing distances (every tee box along the centreline, and the centreline
 *                  itself) within PROOF_BOX_YDS (5); the matches must number at least PROOF_MULTI_PER_HOLE (2) per hole
 *                  on average. Own official cards: 42-46 on eighteen holes, 19-27 on nine. Re-ordered wrong cards: at
 *                  most 26 and 16. Two different printed tees landing on two different mapped positions, hole after
 *                  hole, is not something another course's card does.
 *                  (one tee, 12 holes or more, tee boxes mapped) its yardage is a mapped playing distance within 5 yds
 *                  on PROOF_BOX_SHARE (60%) of the holes AND the hole lengths follow it at one scale within
 *                  PROOF_FOLLOW_PCT (8%) on PROOF_FOLLOW_SHARE (75%). On nine holes one tee against several mapped
 *                  positions is met by chance (9 of 34,460 re-ordered wrong cards) and is NOT a proof.
 *   tee-line       one printed tee IS the mapped centreline: within PROOF_LINE_YDS (8) of its length on PROOF_LINE_SHARE
 *                  (60%) of the holes, at a common scale of 0.97-1.03, the lengths following it within 8% on 75%. One
 *                  target per hole, so chance has little to hit: no re-ordered wrong card on nine or eighteen holes
 *                  (at most 5 of 9 and 8 of 18 within 8 yds). This is the back tee the mapper drew from.
 *   tee-sequence   on PROOF_SEQ_MIN (12) holes or more the mapped lengths follow one tee at one scale: within 8% on
 *                  PROOF_SEQ_SHARE (88%) of the holes with a median difference of at most PROOF_SEQ_MEDIAN (3.5%).
 *                  Own back and second tees: 16-17 of 18, median 0.4-3.6%. Re-ordered wrong cards: at most 15 of 18.
 *  NOT proofs, and what then happens (the map is withheld, scoring is untouched, one Mapping Center task is raised and
 *  closes when a person verifies the map or a later card validates it):
 *   - a card with pars and no yardages: nothing on it can be measured against the ground (shown only on the
 *     three-factor identity evidence below, kind "identity");
 *   - a tee set out far forward of everything mapped (a family tee): its yardages are the distance of nothing mapped;
 *   - one tee on a nine that is not the tee the centreline was drawn from.
 *  Nothing here changes a scorecard or a map. */
export type AssocProof = { kind: "tee-positions" | "tee-line" | "tee-sequence" | "identity"; hit: number; of: number; tee?: number };
export const PROOF_MIN_HOLES = 9, PROOF_SEQ_MIN = 12, PROOF_BOX_YDS = 5, PROOF_LINE_YDS = 8, PROOF_MULTI_PER_HOLE = 2, PROOF_BOX_SHARE = 0.6, PROOF_LINE_SHARE = 0.6,
  PROOF_FOLLOW_PCT = 0.08, PROOF_FOLLOW_SHARE = 0.75, PROOF_SEQ_SHARE = 0.88, PROOF_SEQ_MEDIAN = 3.5;
// ---- QA4: identity evidence (a card that prints no usable yardage) ----
// A scorecard with pars and no yardages cannot be measured against the ground, and par order alone establishes nothing.
// Such a map may still be shown when THREE independent things agree that this ground is this catalog course:
//   name      the OpenStreetMap course boundary the holes were taken from carries the catalog course's name word for
//             word (generic words aside), and no other course in the area is named as well (`named` 2, `rivals` 0).
//             A facility name that is only PART of the course's name (the other eighteen of the same club) is not it;
//   place     that boundary contains the catalog's coordinate, or its nearest tee is within IDENT_NEAR_M of it (a
//             facility's coordinate is often the shared clubhouse). The coordinate must not itself have been derived
//             from the name (a geocode): the catalog gives no identity key for such a record;
//   structure the map is that ONE course, whole: one loop, nothing blended, nothing recovered from outside it, numbers
//             as mapped (not taken from the card); and EVERY hole of the card has a mapped hole whose own par tag
//             equals the card's par (assocReport checks this part, and that no printed yardage is contradicted).
// The evidence is recorded by the server's own map build (`map.idev`) for the name and coordinate it was asked with,
// and is honoured only for the catalog identity with the same key. Par is one of three factors here, never the proof.
export const IDENT_NEAR_M = 1500;
export const identityKey = (name: unknown, lat: unknown, lng: unknown): string | null => {
  const n = String(name ?? "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim(), la = Number(lat), ln = Number(lng);
  return n && Number.isFinite(la) && Number.isFinite(ln) ? `${n}@${la.toFixed(4)},${ln.toFixed(4)}` : null; };
/** What is known about which ground a map shows: nothing; a person said so; name, place and one whole course; or
 *  ("named") the same without the place, because the record does not say where its coordinate came from (every course
 *  saved before that was recorded). "named" never shows a map by itself: see assocProof. */
export type Identity = boolean | "person" | "named";
/** The identity key of a course whose coordinate has no recorded source. */
export const unplacedKey = (key: string | null): string | null => (key ? `?${key}` : null);
export function identityEvidence(map: any, key: string | null | undefined): boolean {
  const e = map && map.idev; if (!key || !e || typeof e !== "object" || e.key !== key) return false;
  if (map.ambiguous || (map.numbering && (map.numbering.by === "card" || map.numbering.by === "withheld")) || map.loops) return false;
  return e.named === 2 && e.rivals === 0 && e.single === true && (e.at === 1 || (Number.isFinite(Number(e.m)) && Number(e.m) <= IDENT_NEAR_M));
}
/** The holes whose par TAG in the map source contradicts the card's par, and how many such contradictions a map of
 *  that many tagged holes may carry before no proof is accepted (a mapper's tag can be wrong; a different course's
 *  tags are wrong on many holes). */
export const parTagSlack = (tagged: number) => Math.max(2, Math.floor(tagged * 0.2));
export function parTagConflicts(ms: HoleMeasure[], rows: CardHole[]): { tagged: number; against: number[] } {
  const byRef = new Map<number, HoleMeasure | null>(); for (const m of ms) if (m.ref != null) byRef.set(m.ref, byRef.has(m.ref) ? null : m);
  let tagged = 0; const against: number[] = [];
  for (const c of rows) { const m = byRef.get(Number(c.num)), par = Number(c.par); if (!m || m.parTag !== true || m.osmPar == null || !PAR_BAND[par]) continue; tagged++; if (m.osmPar !== par) against.push(Number(c.num)); }
  return { tagged, against };
}
export function assocProof(ms: HoleMeasure[], rows: CardHole[], _tf?: TeeFit[], sel?: SelTeeFit | null, identity: Identity = false): AssocProof | null {
  void _tf;
  const yard = yardageProof(ms, rows); if (yard || !identity) return yard;
  const pc = parTagConflicts(ms, rows); if (pc.against.length > parTagSlack(pc.tagged)) return null; // par stays necessary
  // "person": an administrator said which ground is this course's (adminTied). The card's part is then only that it
  // does not contradict the map, which the classification in assocReport decides.
  if (identity === "person") return rows.length >= 3 ? { kind: "identity", hit: rows.length, of: rows.length } : null;
  // the server's own build (see identityEvidence): name + place + one whole course are the caller's; here, the card's
  // part is that it describes the same set of holes and does not contradict the map. P13: the owner's ruling is that a
  // par that differs on a hole or two is a question about the scorecard, not about which course this is, so the pars
  // no longer have to agree on every hole (they may not disagree on more than parTagSlack of them, checked above, and
  // assocReport still rejects a card whose lengths cannot be these holes).
  void sel;
  // "named": nobody recorded where the course's coordinate came from, so the card takes the place of the place: it prints
  // yardages, the map states a par of its own on every hole, and the two agree (one hole may differ on twelve or more).
  if (identity === "named" && !(teeVectors(rows).length && pc.tagged === rows.length && pc.against.length <= (rows.length >= 12 ? 1 : 0))) return null;
  const byRef = new Map<number, HoleMeasure | null>(); for (const m of ms) if (m.ref != null) byRef.set(m.ref, byRef.has(m.ref) ? null : m);
  const numbered = ms.filter((m) => m.ref != null).length;
  if (rows.length >= PROOF_MIN_HOLES && numbered === rows.length && ms.length === rows.length && rows.every((c) => !!byRef.get(Number(c.num)))) return { kind: "identity", hit: rows.length, of: rows.length };
  return null;
}
function yardageProof(ms: HoleMeasure[], rows: CardHole[]): AssocProof | null {
  const vecs = teeVectors(rows); if (!vecs.length) return null; // no yardage on the card: nothing physical to measure
  const byRef = new Map<number, HoleMeasure | null>(); for (const m of ms) if (m.ref != null) byRef.set(m.ref, byRef.has(m.ref) ? null : m); // a number mapped twice anchors nothing
  const minN = Math.max(PROOF_MIN_HOLES, Math.ceil(rows.length * 0.8));
  const holeAt = (i: number) => { const m = byRef.get(Number(rows[i].num)); const L = m ? (m.lineYds ?? m.straightYds) : null; return m && L != null && L > 0 ? { L, B: m.teeLineYds || [] } : null; };
  // 1. several printed tees on several mapped positions
  if (vecs.length >= 2) { let n = 0, boxed = 0, tot = 0;
    rows.forEach((_c, i) => { const h = holeAt(i); if (!h) return; const ys = vecs.map((v) => v[i]).filter((y): y is number => y != null && y > 0).sort((a, b) => a - b); if (!ys.length) return;
      n++; if (h.B.length) boxed++; const D = [h.L, ...h.B].sort((a, b) => a - b); const used = new Set<number>();
      for (const y of ys) { const j = D.findIndex((d, k) => !used.has(k) && Math.abs(d - y) <= PROOF_BOX_YDS); if (j >= 0) { used.add(j); tot++; } } });
    if (n >= minN && boxed >= Math.ceil((n * 2) / 3) && tot >= PROOF_MULTI_PER_HOLE * n) return { kind: "tee-positions", hit: tot, of: n }; }
  // 2-4. one printed tee at a time
  let best: AssocProof | null = null; const rank: Record<AssocProof["kind"], number> = { "tee-positions": 3, "tee-line": 2, "tee-sequence": 1, identity: 0 };
  const take = (p: AssocProof) => { if (!best || rank[p.kind] > rank[best.kind] || (rank[p.kind] === rank[best.kind] && p.hit > best.hit)) best = p; };
  vecs.forEach((v, t) => { const L: number[] = [], Y: number[] = []; let boxed = 0, box = 0, line = 0;
    rows.forEach((_c, i) => { const y = v[i], h = holeAt(i); if (y == null || !(y > 0) || !h) return; L.push(h.L); Y.push(y); if (h.B.length) boxed++;
      if (Math.abs(h.L - y) <= PROOF_LINE_YDS) line++; if ([h.L, ...h.B].some((d) => Math.abs(d - y) <= PROOF_BOX_YDS)) box++; });
    const n = L.length; if (n < minN) return;
    const scale = medianOf(L.map((l, i) => l / Y[i])); if (!(scale >= 0.9 && scale <= 1.6)) return; // beyond that the tee stands far forward of everything mapped
    const res = L.map((l, i) => Math.abs(l / (scale * Y[i]) - 1)); const follow = res.filter((x) => x <= PROOF_FOLLOW_PCT).length, medPct = medianOf(res) * 100;
    if (follow < Math.ceil(n * PROOF_FOLLOW_SHARE)) return;
    if (n >= PROOF_SEQ_MIN && boxed >= Math.ceil((n * 2) / 3) && box >= Math.ceil(n * PROOF_BOX_SHARE)) take({ kind: "tee-positions", hit: box, of: n, tee: t });
    if (line >= Math.ceil(n * PROOF_LINE_SHARE) && scale >= 0.97 && scale <= 1.03) take({ kind: "tee-line", hit: line, of: n, tee: t });
    if (n >= PROOF_SEQ_MIN && follow >= Math.ceil(n * PROOF_SEQ_SHARE) && medPct <= PROOF_SEQ_MEDIAN) take({ kind: "tee-sequence", hit: follow, of: n, tee: t }); });
  return best;
}

/** P12F — how ONE selected tee's yardages sit against the tee positions mapped on each hole. Per hole, the distances
 *  the hole can be played from are the mapped centreline and every mapped tee box (measured along the centreline, so a
 *  dogleg is followed). The selected yardage either IS one of them (within max(12 yds, 4%)), or is shorter than all of
 *  them (a tee that is not mapped, in front of the mapped ones: says nothing), or lies among / beyond them and matches
 *  none (a miss). Measured on the four official multi-tee cards of the corpus: a course's own tees miss at most 3 of 18
 *  and match at least 83% of the comparable holes; another course's tees match at most 70%. */
export type SelTeeFit = { n: number; match: number; miss: number; forward: number; boxes: number; follows: boolean; farForward: boolean };
export function selectedTeeFit(ms: HoleMeasure[], rows: CardHole[]): SelTeeFit {
  let n = 0, match = 0, miss = 0, forward = 0, boxes = 0; const ratio: number[] = [];
  for (const c of rows) { const y = Number(c.tees?.[0] ?? (cardRange(c).min === cardRange(c).max ? cardRange(c).max : NaN)); const m = ms.find((x) => x.ref === Number(c.num)); const L = m ? (m.lineYds ?? m.straightYds) : null;
    if (!(y > 0) || !m || L == null || !(L > 0)) continue;
    n++; ratio.push(L / y); const D = [L, ...(m.teeLineYds || [])]; if (m.teeLineYds && m.teeLineYds.length) boxes++;
    const tol = Math.max(12, 0.04 * y);
    if (D.some((d) => Math.abs(d - y) <= tol)) match++; else if (y < Math.min(...D) - tol) forward++; else miss++; }
  const cmp = match + miss;
  return { n, match, miss, forward, boxes, follows: boxes >= 6 && match >= 8 && match >= cmp * 0.8, farForward: n >= 6 && forward >= n * 0.8 && medianOf(ratio) > 1.6 };
}

/** Compact result for a hole-map response (the golfer never sees per-hole evidence). */
export const assocSummary = (r: AssocReport) => ({ status: r.status, validated: r.validated === true, ...(r.proof ? { proof: r.proof.kind } : {}), confidence: r.confidence, fails: r.fails, measured: r.measured, issues: r.issues.slice(0, 4),
  ...(r.perTee ? { teeOff: r.perTee.off, teeN: r.perTee.n } : {}), ...(r.unit && r.unit.source !== "assumed" ? { unit: r.unit.unit, unitSource: r.unit.source } : {}) });

/** P12R §1 — the card holes whose own geometry cannot be trusted even when the course as a whole passes: the mapped
 *  hole fails this card hole, or its number is mapped twice. (An unmapped hole simply has no geometry to show.) */
export function holesToHold(r: AssocReport | null | undefined): number[] {
  if (!r) return [];
  const dup = new Set<number>(); for (const i of r.issues) { const m = /^duplicate mapped hole numbers?: (.+)$/.exec(i); if (m) m[1].split(",").forEach((x) => dup.add(Number(x.trim()))); }
  return r.holes.filter((h) => h.verdict === "fails" || dup.has(h.num) || (r.apart || []).includes(h.num)).map((h) => h.num).sort((a, b) => a - b);
}
/** verified = a person checked it · conflicting = cannot be this scorecard · incomplete = holes missing or too little
 *  to judge · plausible = fits the scorecard, never checked by a person. ("unavailable" = no map at all; "unchecked" =
 *  no scorecard to compare against.) */
export type GeoState = "verified" | "plausible" | "incomplete" | "conflicting" | "unavailable" | "unchecked";
export function geoStateOf(r: AssocReport | null | undefined, verified: boolean): GeoState {
  if (verified) return "verified";
  if (!r) return "unchecked";
  if (r.status === "mismatch") return "conflicting";
  if (r.status === "unknown" && r.validated && !r.holes.some((h) => h.ref == null)) return "plausible"; // P13: identity alone (the card says nothing comparable)
  if (r.status === "unknown" || r.holes.some((h) => h.ref == null) || r.holes.filter((h) => h.verdict === "unknown").length > 1) return "incomplete";
  return "plausible";
}
/** WCA — may GPS guidance be shown from this map? Only when a person verified it or the scorecard positively validates it
 *  (AssocReport.validated). No report (no scorecard to judge against) is not a validation. */
export const guidanceShown = (r: AssocReport | null | undefined, verified: boolean) => verified || (!!r && r.validated === true);
/** Should GPS guidance from this map be withheld? Whenever it is not positively validated or verified. */
export const guidanceWithheld = (r: AssocReport | null | undefined, verified: boolean) => !!r && !guidanceShown(r, verified);
/** WCA — an ADMINISTRATOR tied this course to these holes: the map was built from the nine-to-loop assignment a person
 *  made in the mapping workspace (`loopBy: "assigned"`, set only by the server from the catalog's stored assignment).
 *  QA4 — or an administrator chose which OpenStreetMap course is this catalog course ("Use this OpenStreetMap course" in
 *  the workspace: `tiedBy: "admin-osm"`, set only by the catalog on that audited action).
 *  That is a person's decision about which holes are this course's, so a map the scorecard does not contradict is
 *  shown without further proof; a scorecard that contradicts it (mismatch) still withholds it. */
export const adminTied = (map: any): boolean => !!map && (map.loopBy === "assigned" || map.tiedBy === "admin-osm" || map.tiedBy === "admin") && !(map.numbering && map.numbering.by === "card");
/** QA4 — is the IDENTITY of this map's ground established for the catalog course with this key: by a person (adminTied)
 *  or by the three-factor evidence of the server's own build (identityEvidence)? What assocReport's `identity` option takes. */
export const identityFor = (map: any, key: string | null | undefined): Identity => (adminTied(map) ? "person" : key && key[0] === "?" ? identityEvidence(map, key.slice(1)) && "named" : identityEvidence(map, key));
/** P13 — may a map be shown with NO scorecard to compare it with? The owner's ruling: a missing scorecard must not
 *  invalidate reliable geometry. Yes when WHICH ground this is stands on its own evidence (identityFor: a person tied
 *  it, or name + place + one whole course) and the map is a complete course by itself: holes numbered 1..9 or 1..18,
 *  each number once, each with a tee and a green. Nothing is said about par or yardage: only measured distances show. */
export function wholeCourseMap(map: any, identity: Identity): boolean {
  if (!identity || identity === "named" || !map || map.available === false || map.ambiguous) return false;
  if (identity === "person") return true;
  const ms = (Array.isArray(map.holes) ? map.holes : []).map(measureHole), refs = new Set(ms.map((m: HoleMeasure) => m.ref));
  return (ms.length === 9 || ms.length === 18) && refs.size === ms.length && ms.every((m: HoleMeasure) => m.ref != null && m.ref >= 1 && m.ref <= ms.length && m.hasTee && m.hasGreen && (m.lineYds ?? 0) >= PAR_BAND[3][0] && (m.lineYds ?? 0) <= PAR_BAND[6][1]);
}
/** P13 — an administrator edited or published THIS course's map in the workspace (`tiedBy: "admin"`, set only by the
 *  catalog on that audited action). `tiedCard` is the scorecard revision the administrator was told it does not match
 *  and published anyway: the disagreement is then a decision a person made, for that scorecard revision only. */
export const adminPublished = (map: any): boolean => !!map && map.tiedBy === "admin";
export const adminAccepted = (map: any, cardRev: string | null | undefined): boolean => adminPublished(map) && typeof map.tiedCard === "string" && !!map.tiedCard && map.tiedCard === cardRev;

/** Why it is withheld, for the answer and the Mapping Center: "mismatch" (cannot be this scorecard) or "unvalidated". */
export const withheldWhy = (r: AssocReport | null | undefined): "mismatch" | "unvalidated" => (r && r.status === "mismatch" ? "mismatch" : "unvalidated");

// ---- P12 round 3 — validation bound to exact revisions ----
// A validation verdict is a statement about ONE scorecard and ONE geometry, judged by ONE version of this engine. It is
// only honoured while all three still match; otherwise the map is validated again before it is served as validated.
//   cardRevOf   content revision of a catalog scorecard (holes + every tee's rows). Any change to par, stroke index,
//               yardage, hole numbering, nines or tees changes it; nothing else does.
//   geoSigOf    signature of stored hole geometry: numbers, tee, green centre and every centerline point (to ~1 m).
//   ASSOC_ENGINE bumped whenever holeFit / assocReport classify differently.
export const ASSOC_ENGINE = 12; // 12: holes in conflict are set apart and the others judged by themselves (assocReport), and a name without a recorded place counts when the whole card agrees. 11: a map may be shown without a perfect scorecard: par is no longer a condition of a physical proof (measured: still no wrong pairing), a row whose own par and yardage disagree is a scorecard question, name + place + one whole course stands with a few par differences or with no scorecard, and a map an administrator published is shown (P13) · 10: par order alone never validates (the par-tags proof is gone; par tags are a necessary condition only); every proof is measured against other courses' real holes re-ordered to this map's par order; a card with no yardages, a far-forward tee and one tee on a nine away from the drawn tee are withheld until verified (QA4) · 9: "ok" needs positive evidence (assocProof: tee positions, tee sequence on 12+ holes, par tags); a map that is not positively validated gives no guidance; par tags excuse a far-forward tee on few holes (WCA) · 8: on fewer than 12 holes a one-tee card needs a positive tee anchor to be "ok" and a far-forward tee is not excused; a yardage contradicted by the mapped tee positions is a mismatch; numbers taken from the card are never "ok" by that card (review 1) · 7: a multi-tee card none of whose tees is followed or anchored is a mismatch; unnumbered holes numbered from the card only on a decisive margin (GAP1c) · 6: a one-tee card is judged against mapped tee positions; far-forward tees judged on par (P12F) · 4: per-tee wrong-course test + card unit handling (P12R3 universal engine) · 5: unchecked holes are not "ok"; metres inferred only from a constant factor
/** A copy of a map kept on a phone stays in use when its guidance was allowed under this revision or a later one: 12 only
 *  shows more than 11 did, so a golfer without a signal does not lose a map because the app was updated. */
export const GUIDANCE_KEPT_SINCE = 11;
const fnv = () => { let h = 2166136261 >>> 0; return { str(s: string) { for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } }, out: () => h.toString(36) }; };
export function cardRevOf(holes: any[] | null | undefined, tees?: any[] | null): string {
  const f = fnv(); const row = (h: any) => `${String(h?.nine ?? "")}#${Number(h?.num) || 0}:${Number(h?.par) || 0}:${Number(h?.si) || 0}:${Number(h?.yards) || 0};`;
  const hs = Array.isArray(holes) ? holes : [];
  f.str(`h${hs.length}|`); for (const h of hs) f.str(row(h));
  const ts = (Array.isArray(tees) ? tees : []).filter((t) => t && typeof t === "object").map((t) => `${String(t.name ?? "")}${declaredUnit(t) ? `~${declaredUnit(t)}` : ""}=${(Array.isArray(t.holes) ? t.holes : []).map(row).join("")}`).sort(); // a declared unit is part of the yardage
  f.str(`t${ts.length}|`); for (const t of ts) f.str(t + "/");
  return `c${hs.length}-${f.out()}`;
}
export function geoSigOf(mapHoles: any[] | null | undefined, v1 = false): string {
  const f = fnv(); const r5 = (v: any) => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 1e5) : "x");
  const pt = (p: any) => (Array.isArray(p) && p.length >= 2 ? `${r5(p[0])},${r5(p[1])}` : "-");
  // P12F — the mapped tee boxes are part of the judged geometry (a one-tee card is validated against them), so moving,
  // adding or removing one makes the stamp stale. A hole with no tee box signs exactly as before.
  const boxes = (h: any) => { const b = (Array.isArray(h?.tees) ? h.tees : []).filter((t: any) => Array.isArray(t) && t.length).map((t: any) => t.map(pt).join(" ")).sort(); return b.length && !v1 ? `|T${b.join("/")}` : ""; };
  const hs = (Array.isArray(mapHoles) ? mapHoles : []).map((h) => `${h?.ref == null ? "?" : Number(h.ref)}|${pt(h?.tee)}|${pt(h?.greenC)}|${(Array.isArray(h?.line) ? h.line : []).map(pt).join(" ")}${boxes(h)}`).sort();
  for (const s of hs) f.str(s + ";");
  return `g${hs.length}-${f.out()}`;
}
/** The signature as builds before engine 6 wrote it (no tee boxes). Decisions a PERSON made and bound to a geometry
 *  under such a build (an administrator's conflict resolution, a golfer's pin suggestion) were made against exactly
 *  this value; they stay bound to the same geometry after the upgrade, so they are honoured when either signature of
 *  the geometry in hand matches. An automatic validation stamp is NOT (it is simply judged again). */
export const geoSigV1Of = (mapHoles: any[] | null | undefined): string => geoSigOf(mapHoles, true);
export const geoSigMatches = (stored: unknown, mapHoles: any[] | null | undefined): boolean => typeof stored === "string" && !!stored && (stored === geoSigOf(mapHoles) || stored === geoSigV1Of(mapHoles));
/** The stored validation stamp of a shared map: what it was judged against, and the verdict. */
export type MapValidation = { cardRev: string; geoSig: string; engine: number; status: AssocStatus; hold: number[]; at: number; /** P13 — AssocReport.validated */ validated?: boolean };
export const validationCurrent = (v: Partial<MapValidation> | null | undefined, cardRev: string | null, geoSig: string | null) =>
  !!v && !!cardRev && !!geoSig && v.cardRev === cardRev && v.geoSig === geoSig && v.engine === ASSOC_ENGINE;
/** An administrator's resolution of one contradicted hole on a verified map: honoured only for the exact scorecard
 *  revision and geometry it was made against. */
export type HoleResolution = { hole: number; cardRev: string; geoSig: string; by: string; reason: string; evidence: string; at: number };
export const activeResolutions = (list: HoleResolution[] | null | undefined, cardRev: string | null, geoSig: string | null, geoSigV1: string | null = null): number[] =>
  [...new Set((Array.isArray(list) ? list : []).filter((r) => r && r.cardRev === cardRev && (r.geoSig === geoSig || (!!geoSigV1 && r.geoSig === geoSigV1)) && Number.isInteger(Number(r.hole))).map((r) => Number(r.hole)))].sort((a, b) => a - b);

// ---- P12 round 3 — one description of what is wrong with a course's map (for the Mapping Center) ----
// Pure: derived only from what a hole-map response / saved-map record already carries. It decides nothing and changes
// nothing; a task queue can be built on the codes. Severity: "block" = guidance from this map (or this hole) must not be
// shown as it stands · "review" = a person should look · "info" = context.
export type MapIssueCode =
  | "map-missing"            // no map: OpenStreetMap answered and has no golf geometry here (genuinely absent)
  | "shape-doubt"            // a mapped shape no golf hole can have (holeShapes.ts): held back from golfers, for a person to redraw or remove
  | "provider-outage"        // no map: no geometry source could be reached (retry; says nothing about the course)
  | "card-absent"            // the catalog has no scorecard for this course
  | "card-not-authoritative" // a scorecard exists that no provider or administrator stands behind: used as it is, and worth a look (P13)
  | "card-incomplete"        // authoritative scorecard with holes that have no par, or too few holes to judge
  | "card-par-doubt"         // P13 — one scorecard row contradicts itself (a par its own yardage rules out): the scorecard needs correcting, the map is not in question
  | "layout-unvalidated"     // a selection of nines: not validated hole by hole yet
  | "hole-missing"           // a scorecard hole with no mapped hole
  | "hole-unnumbered"        // mapped holes that carry no hole number
  | "tee-missing" | "green-missing"
  | "hole-fails-card"        // this mapped hole cannot be the scorecard hole with its number
  | "duplicate-number"       // a hole number mapped more than once
  | "ambiguous-build"        // the automatic build blended several courses / nines (duplicate numbers in the chosen ground)
  | "course-mismatch"        // the geometry as a whole cannot be this scorecard
  | "map-unvalidated"        // WCA — not rejected, but nothing positively ties this map to the scorecard (or there is no authoritative scorecard): golfers get no distances from it until it is validated or a person verifies it
  | "numbering-suggestion"   // another numbering would fit (shift / reverse / swap): for an administrator to judge
  | "verified-conflict"      // a VERIFIED map's hole is contradicted by the scorecard: guidance withheld for that hole
  | "verified-conflict-resolved" // ... and an administrator resolved it for this exact scorecard + geometry
  | "validation-stale"       // the stored validation was made against another scorecard revision / geometry / engine
  | "unbanked";              // served live for this request only: not a shared map
export type MapIssue = { code: MapIssueCode; severity: "block" | "review" | "info"; hole?: number; detail: string };
export type MapIssueInput = {
  /** the hole-map response or saved map ({available, holes, reason?, ambiguous?}); null = nothing at all */
  map: any | null;
  /** the scorecard rows it is judged against (null = none usable) */
  card?: CardHole[] | null;
  /** where that card stands: "authoritative" | "not-authoritative" | "absent" | "layout" (nines selection) */
  cardState?: "authoritative" | "not-authoritative" | "absent" | "layout";
  verified?: boolean;
  /** holes an administrator resolved for the CURRENT scorecard revision + geometry */
  resolved?: number[];
  /** stored stamp state for a saved map */
  stamp?: "current" | "stale" | "none";
  /** true when the map is a saved shared map; false when built live for this response */
  banked?: boolean;
  /** QA4 — the catalog's identity key for this course (identityKey), when its coordinate is not name-derived */
  idKey?: string | null;
  /** P13 — the scorecard revision (an administrator's acceptance of a disagreement is bound to it) */
  cardRev?: string | null;
};
/** GAP1(c) — why the card did not number the holes, with the measured margin (the parser records it on the map). */
const numNote = (m: any): string => { const n = m && m.numbering; if (!n || n.by !== "withheld") return ""; return `; the scorecard did not settle the numbering${n.margin != null ? ` (margin ${n.margin}, needed ${n.need})` : ""}${n.why ? `: ${n.why}` : ""}`; };
export function mapIssues(i: MapIssueInput): MapIssue[] {
  const out: MapIssue[] = []; const add = (code: MapIssueCode, severity: MapIssue["severity"], detail: string, hole?: number) => out.push(hole == null ? { code, severity, detail } : { code, severity, hole, detail });
  const cs = i.cardState || (i.card && i.card.length ? "authoritative" : "absent");
  if (cs === "absent") add("card-absent", "review", "no scorecard in the catalog: the map cannot be validated");
  else if (cs === "not-authoritative") add("card-not-authoritative", "info", "the scorecard has not been confirmed by a person");
  else if (cs === "layout") add("layout-unvalidated", "info", "a selection of nines is not validated hole by hole yet");
  const card = (cs === "authoritative" || cs === "not-authoritative") && Array.isArray(i.card) ? i.card : null;
  if (card && card.length >= 3) for (const n of cardParDoubts(card).doubt) { const r = card.find((c) => Number(c.num) === n), g = r ? cardRange(r) : { min: null, max: null }; add("card-par-doubt", "review", `the scorecard says par ${r?.par} at ${g.max ?? "?"} yards`, n); }
  if (cs === "authoritative") {
    const noPar = (card || []).filter((c) => !(Number(c.par) >= 3 && Number(c.par) <= 6)).map((c) => c.num);
    if (!card || card.length < 3) add("card-incomplete", "review", "the scorecard has too few holes to validate a map");
    else if (noPar.length) add("card-incomplete", "review", `the scorecard has no par for hole${noPar.length > 1 ? "s" : ""} ${noPar.join(", ")}`);
  }
  const m = i.map;
  if (!m || !m.available || !Array.isArray(m.holes) || !m.holes.length) {
    if (m && m.reason === "provider-unavailable") add("provider-outage", "info", "no geometry source could be reached; this says nothing about the course");
    else add("map-missing", "review", m && m.reason === "no-geometry" ? "OpenStreetMap has no golf holes mapped here" : "no map for this course");
    return out;
  }
  if (i.banked === false) add("unbanked", "info", "built live for this request; not a shared map");
  if (i.stamp === "stale") add("validation-stale", "info", "validated again: the scorecard, the geometry or the rules changed since the stored validation");
  const amb = m.ambiguous && typeof m.ambiguous === "object" ? m.ambiguous : null;
  if (amb && !i.verified) add("ambiguous-build", "block", `the automatic build blended several courses or nines${Array.isArray(amb.dup) && amb.dup.length ? ` (hole numbers mapped twice: ${amb.dup.join(", ")})` : ""}`);
  for (const h of m.holes) {
    const ms = measureHole(h); if (ms.ref == null) continue;
    if (!ms.hasGreen) add("green-missing", "review", "no green mapped", ms.ref);
    if (!ms.hasTee) add("tee-missing", "review", "no tee mapped", ms.ref);
    // a shape nobody can play (holeShapes.ts): held back from golfers, one line for the hole whatever the number of shapes, for a person to redraw or remove
    const odd = holeDoubts(h); if (odd.length) add("shape-doubt", "review", `not shown to golfers: ${odd.slice(0, 3).map((d) => d.detail).join("; ")}${odd.length > 3 ? ` and ${odd.length - 3} more` : ""}`, ms.ref);
  }
  if (!card || card.length < 3) {
    const un = m.holes.filter((h: any) => !Number.isFinite(Number(h?.ref)) || h?.ref == null).length;
    if (un) add("hole-unnumbered", "review", `${un} mapped hole${un > 1 ? "s have" : " has"} no hole number` + numNote(m));
    // WCA — no authoritative scorecard can validate this map, so no golfer is shown distances from it on the catalog's
    // word (a golfer's own scorecard may still positively match it, for that golfer only). One task for the layout.
    if (!i.verified && !amb && cs !== "absent" && !wholeCourseMap(m, identityFor(m, i.idKey))) add("map-unvalidated", "review", cs === "layout" ? "this selection of nines has no validated hole map: golfers are shown distances only where their own scorecard positively matches the mapped holes. Assign each nine its loop, or verify the map" : "no authoritative scorecard validates this hole map: golfers are shown distances only where their own scorecard positively matches the mapped holes. Verify the map, or add the official scorecard");
    return out;
  }
  const byCard = !!(m.numbering && m.numbering.by === "card") && !i.verified;
  const rep = assocReport(m.holes, card, { numberedFromCard: byCard, identity: !i.verified && identityFor(m, i.idKey) }); const resolved = new Set((i.resolved || []).map(Number));
  if (byCard) add("hole-unnumbered", "review", `${Number(m.numbering.holes) || "some"} mapped holes have no hole number in the source: the numbers shown were taken from the scorecard${m.numbering.margin != null ? ` (margin ${m.numbering.margin}, needed ${m.numbering.need})` : ""} and stay unconfirmed until a person verifies the map`);
  const dup = new Set<number>(); for (const s of rep.issues) { const x = /^duplicate mapped hole numbers?: (.+)$/.exec(s); if (x) x[1].split(",").forEach((v) => dup.add(Number(v.trim()))); }
  if (rep.issues.some((s) => /no hole number$/.test(s))) add("hole-unnumbered", "review", (rep.issues.find((s) => /no hole number$/.test(s)) as string) + numNote(m));
  const accepted = !i.verified && adminAccepted(m, i.cardRev);
  for (const h of rep.holes) {
    if (!i.verified && adminPublished(m) && resolved.has(h.num)) { add("verified-conflict-resolved", "info", "an administrator published this hole knowing that the scorecard differs", h.num); continue; }
    if (h.ref == null) { add("hole-missing", "review", "no mapped hole for this scorecard hole", h.num); continue; }
    const bad = h.verdict === "fails" || dup.has(h.num);
    if (dup.has(h.num)) add("duplicate-number", i.verified ? "review" : "block", "this hole number is mapped more than once", h.num);
    if (h.verdict === "fails") add("hole-fails-card", i.verified ? "review" : "block", h.notes.join("; ") || "cannot be this scorecard hole", h.num);
    if (bad && i.verified) {
      if (resolved.has(h.num)) add("verified-conflict-resolved", "info", "an administrator resolved this conflict for the current scorecard and geometry", h.num);
      else add("verified-conflict", "block", "the verified map and the official scorecard disagree on this hole: guidance is withheld until an administrator resolves it", h.num);
    }
  }
  if (rep.status === "mismatch" && !i.verified && !accepted) add("course-mismatch", "block", rep.issues[rep.issues.length - 1] || "the geometry cannot be this scorecard");
  // WCA — not rejected is not validated: golfers are shown no distances from this map. ONE task for the course and
  // layout; it closes only when a later check positively validates the map or a person verifies it.
  else if (!i.verified && !accepted && !amb && rep.validated !== true && !adminTied(m)) add("map-unvalidated", "block", `golfers are shown no distances from this map: ${rep.issues.filter((x) => !/^(duplicate mapped|no mapped hole for|\d+ mapped holes? ha)/.test(x)).slice(-1)[0] || "nothing positively ties it to the scorecard"}`);
  // P15 — the map source states a par of its own on this hole and the scorecard states another. A question about ONE of
  // them, for a person: never a par change, never evidence against the map (assocReport decides that), and not asked
  // when so many differ that this may be another course's card (course-mismatch says so), nor on a hole already listed
  // as in conflict: that question covers it.
  if (!amb) {
    const mss = m.holes.map((h: any) => measureHole(h)) as HoleMeasure[], pc = parTagConflicts(mss, card), said = new Set(out.filter((x) => x.hole != null && ["card-par-doubt", "verified-conflict", "verified-conflict-resolved", "hole-fails-card"].includes(x.code)).map((x) => x.hole));
    if (pc.against.length <= parTagSlack(pc.tagged)) for (const n of pc.against) if (!said.has(n)) add("card-par-doubt", "review", `the scorecard says par ${card.find((c) => Number(c.num) === n)?.par}, OpenStreetMap says par ${mss.find((x) => x.ref === n)?.osmPar}: check the club's current card`, n);
  }
  if (rep.suggestion) add("numbering-suggestion", "review", rep.suggestion.detail);
  return out;
}
// =====================================================================================================================
// P12R3 — universal OSM mapping: hole identification, loops / nines, structural evidence. Pure; no course is named here.
// =====================================================================================================================

/** A golf=hole way's identity as mapped: its number and, where the mapper recorded one, the nine / loop / course it
 *  belongs to ("1N", "N1", "East 3", "Red 7", "A1", "10 (Blue)", name "West Hole 10", "L'Aigle - Trou n°4" ...). */
export type HoleRef = { num: number | null; group: string | null; label: string | null; src: "ref" | "name" | "tag" | "none"; nameNum: number | null; alt: number | null;
  /** where the group came from: a name-derived group is evidence only when it recurs on several holes (see the parser) */
  gsrc?: "ref" | "name" | "tag" | "none" };
// The word for "hole" (and "number") in the languages OSM golf mappers commonly write, so it is never taken for a nine.
const HOLE_WORDS = new Set(["hole", "holes", "loch", "bahn", "spielbahn", "trou", "hoyo", "agujero", "buca", "buraco", "hal", "hul", "hull", "hola", "halet", "reika", "vayla", "baan", "jamka", "dolek", "dołek", "otwor", "lubang", "fairway", "ホール", "番", "号", "號", "洞", "홀", "번", "tee", "green"]);
const NUM_WORDS = new Set(["no", "nr", "num", "numero", "number", "n°", "nº"]);
// Words that introduce a VALUE of the hole (its par, stroke index, length, tee category), never its number or its nine.
const ATTR_WORDS = new Set(["par", "pars", "hcp", "hdcp", "hcap", "handicap", "hdc", "si", "index", "stroke", "strokeindex", "yards", "yard", "yds", "yd", "m", "meter", "meters", "metre", "metres", "metros", "mts",
  "men", "mens", "ladies", "lady", "women", "womens", "gents", "herren", "damen", "hommes", "dames", "caballeros", "damas"]);
// Ordinal endings written after a number ("1st", "7th"); the one-letter and Romance forms count only beside a hole word ("7e trou", "3º hoyo").
const ORD_ALWAYS = new Set(["st", "nd", "rd", "th"]), ORD_WITH_HOLE = new Set(["e", "er", "ere", "eme", "me", "o", "a", "ste", "de", "te"]);
const deaccent = (x: string) => x.normalize("NFD").replace(/\p{M}+/gu, "");
/** Tokens of a ref / name tag. `nums` are candidate hole numbers in reading order (a value after "par" / "hcp" / a
 *  length word is not one); `marked` is the number a hole word or number mark points at ("Hole 7", "Trou n°4", "#5",
 *  "7th Hole", "第4洞"); `words` are possible nine / loop words, `before` those written before the marked number. */
function refTokens(raw: unknown): { nums: number[]; words: string[]; marked: number | null; before: string[]; holeWord: boolean } {
  // NFKC folds full-width digits and letters ("１２" -> "12"); "n°4" / "No. 4" / "#4" / "№4" are number marks, not a nine "N".
  let t = String(raw ?? "").normalize("NFKC").toLowerCase();
  t = t.replace(/(^|[^\p{L}])n\s*[°º]\s*(?=\d)/gu, "$1 no ").replace(/[#№](?=\s*\d)/g, " no ").replace(/[#№]/g, " ");
  // hole / ordinal marks written without a space in CJK ("3番ホール", "第4洞", "7번홀") are the word "hole"
  t = t.replace(/第(?=\s*\d)|番ホール|ホール|番|号|號|洞|번홀|홀|번/gu, " hole ");
  const parts = t.match(/\d+|[\p{L}\p{M}]+/gu) || []; const nums: number[] = [], words: string[] = [], before: string[] = []; let marked: number | null = null;
  const isNum = (x: string | undefined) => !!x && /^\d+$/.test(x); const wd = (x: string | undefined) => (x && !isNum(x) ? deaccent(x) : "");
  const isHole = (x: string | undefined) => !!x && !isNum(x) && (HOLE_WORDS.has(deaccent(x)) || HOLE_WORDS.has(x));
  const holeWord = parts.some(isHole);
  const isOrd = (i: number) => i > 0 && isNum(parts[i - 1]) && (ORD_ALWAYS.has(wd(parts[i])) || (holeWord && ORD_WITH_HOLE.has(wd(parts[i]))));
  for (let i = 0; i < parts.length; i++) { const p = parts[i];
    if (isNum(p)) { const v = parseInt(p, 10); if (!(p.length <= 2 && v >= 1)) continue;
      if (wd(parts[i - 1]).length > 1 && ATTR_WORDS.has(wd(parts[i - 1])) && !isOrd(i - 1)) continue; // "Par 3", "HCP 4", "SI 12": a value, not the hole's number
      nums.push(v);
      const prevMark = isHole(parts[i - 1]) || (NUM_WORDS.has(wd(parts[i - 1])) && !!parts[i - 1]);
      const nextMark = isHole(parts[i + 1]) || (isOrd(i + 1) && isHole(parts[i + 2]));
      if (marked == null && (prevMark || nextMark)) { marked = v; before.push(...words); }
      continue; }
    const d = deaccent(p);
    if (isHole(p)) continue;
    if (NUM_WORDS.has(d) && isNum(parts[i + 1])) continue;
    if (isOrd(i)) continue;
    if (ATTR_WORDS.has(d) && (p.length > 1 || (isNum(parts[i - 1]) && parts[i - 1].length >= 3))) continue; // "320 m" is a length; "M1" / "1M" is a loop
    words.push(d);
  }
  return { nums, words, marked, before, holeWord };
}
const groupKeyOf = (words: string[]) => words.join("").replace(/[^\p{L}\p{N}]/gu, "").slice(0, 32);
/** Parse a golf=hole way's tags (ref, name, and the course tags some mappers use) into number + group. */
export function parseHoleRef(tags: any): HoleRef {
  const tg = tags && typeof tags === "object" ? tags : { ref: tags };
  const r = refTokens(tg.ref), n = refTokens(tg.name);
  const hasRef = String(tg.ref ?? "").trim() !== "";
  let num: number | null = r.marked ?? (r.nums.length ? r.nums[0] : null); let src: HoleRef["src"] = num != null ? "ref" : "none";
  const alt = r.nums.length > 1 ? r.nums.find((v) => v !== num) ?? null : null;
  // The name's number: the one a hole word or number mark points at ("Hole 7 Par 3" is hole 7), else the only number in
  // the name, else the first one that is not a par / handicap / length value. A hole's own name ("Road", "Burn")
  // carries none. It is never taken from the value written after "par" or "hcp".
  const nameNum = n.marked ?? (n.nums.length ? n.nums[0] : null);
  if (num == null && nameNum != null) { num = nameNum; src = "name"; }
  let words: string[] = r.words.length ? r.words : []; let gsrc: HoleRef["src"] = words.length ? "ref" : "none";
  // The name counts as "<group> <number>" only when it carries a number; with a hole word, only the words written
  // BEFORE the hole number name a nine ("West Hole 10") — what follows describes the hole ("Hole 5 - Burn").
  if (!words.length && nameNum != null) { const nw = n.marked != null && n.holeWord ? n.before : n.words; if (nw.length) { words = nw; gsrc = "name"; } }
  if (!words.length) for (const k of ["golf:course:name", "golf:course", "course:name", "course", "loop"]) { const v = String(tg[k] ?? "").trim(); if (v) { words = refTokens(v).words; if (!words.length) words = [deaccent(v.toLowerCase())]; gsrc = "tag"; break; } }
  const key = groupKeyOf(words);
  return { num, group: key || null, label: key ? words.join(" ") : null, src: hasRef || src !== "none" ? (src === "none" ? gsrc : src) : gsrc, nameNum: nameNum != null && num != null && nameNum !== num ? nameNum : null, alt, gsrc: key ? gsrc : "none" };
}

export type GroupItem = { num: number | null; group: string | null; label?: string | null; nameNum?: number | null; tee: LL | null; green: LL | null; id?: number | string };
export type HoleGroup = { key: string; label: string; source: "label" | "relation" | "routing" | "single"; holes: number; nums: number[]; missing: number[]; dup: number[]; idx: number[]; start: LL | null };
export type Grouping = { groups: HoleGroup[]; assign: (string | null)[]; nums: (number | null)[]; determined: boolean; how: "single" | "labels" | "routing" | "undetermined"; notes: string[] };
const dM = (a: LL | null, b: LL | null) => (a && b ? geoMeters(a, b) : Infinity);
function permutations<T>(a: T[], k: number): T[][] { if (k === 0) return [[]]; const out: T[][] = []; a.forEach((x, i) => { for (const r of permutations(a.filter((_, j) => j !== i), k - 1)) out.push([x, ...r]); }); return out; }
/**
 * Split the mapped holes of one piece of ground into the loops they belong to (nines of a 27-hole facility, two 18s
 * drawn inside one boundary...).
 *   1. Labels: a suffix / prefix on the number, a "<name> <number>" name tag, a course tag, or relation membership
 *      (the caller folds a relation's name into `group`).
 *   2. Routing, for holes that carry no label yet share numbers: loops are followed hole by hole — the hole numbered
 *      n+1 whose tee is nearest the green of n — and a step is accepted only when it is clearly better than the
 *      alternative. One unclear step makes the whole split "undetermined" (the caller reports it as ambiguous).
 * A hole left without a label next to labelled loops joins the one loop that lacks its number (else the nearest by
 * routing, when clear). A duplicated number inside a loop is repaired from the hole's own name ("Cashen 10" tagged
 * ref 4) when that fills a gap. Nothing is invented: no hole is created, moved or numbered from length or par.
 */
export function groupHoles(items: GroupItem[]): Grouping {
  const n = items.length; const notes: string[] = []; const assign: (string | null)[] = items.map((x) => x.group || null); const nums = items.map((x) => (x.num != null && Number.isFinite(x.num) ? x.num : null));
  const labelOf = new Map<string, string>(); items.forEach((x) => { if (x.group && !labelOf.has(x.group)) labelOf.set(x.group, String(x.label || x.group)); });
  const srcOf = new Map<string, HoleGroup["source"]>(); for (const k of labelOf.keys()) srcOf.set(k, "label");
  const dupIn = (ix: number[]) => { const c = new Map<number, number>(); ix.forEach((i) => { if (nums[i] != null) c.set(nums[i] as number, (c.get(nums[i] as number) || 0) + 1); }); return [...c.entries()].filter(([, v]) => v > 1).map(([k]) => k); };
  let how: Grouping["how"] = labelOf.size ? "labels" : "single"; let determined = true;
  const open = () => items.map((_, i) => i).filter((i) => assign[i] == null);
  // Holes with no label: needed when they share numbers with each other, or sit next to labelled loops. Loops are
  // followed in number order. A labelled loop is a loop already begun (it can only take numbers it lacks); the others
  // start at their lowest number. Each candidate goes to the loop whose previous green is nearest its tee.
  const rest = open().filter((i) => nums[i] != null);
  if (rest.length && (labelOf.size || dupIn(rest).length)) {
    const order = [...new Set(rest.map((i) => nums[i] as number))].sort((a, b) => a - b);
    const all = items.map((_, i) => i).filter((i) => nums[i] != null); const kmax = Math.max(...[...new Set(all.map((i) => nums[i] as number))].map((v) => all.filter((i) => nums[i] === v).length));
    type Chain = { key: string | null; ix: number[] };
    const chains: Chain[] = [...labelOf.keys()].map((key) => ({ key, ix: items.map((_, i) => i).filter((i) => assign[i] === key && nums[i] != null) }));
    const NEW = 500; let clear = kmax <= 4; const placed: string[] = [];
    for (const v of order) { if (!clear) break;
      const cands = rest.filter((i) => nums[i] === v);
      const lacking = chains.map((c, ci) => ci).filter((ci) => !chains[ci].ix.some((i) => nums[i] === v));
      const slots = [...lacking, ...Array.from({ length: Math.max(0, kmax - chains.length) }, (_, j) => chains.length + j)];
      if (cands.length > slots.length) { clear = false; break; }
      const link = (ci: number, i: number) => { if (ci >= chains.length) return NEW; const c = chains[ci];
        const lower = c.ix.filter((j) => (nums[j] as number) < v).sort((x, y) => (nums[y] as number) - (nums[x] as number))[0], higher = c.ix.filter((j) => (nums[j] as number) > v).sort((x, y) => (nums[x] as number) - (nums[y] as number))[0];
        // nearest neighbour in number: the green before (or, for a loop that only has later holes, the tee after); a gap of several numbers proves little
        const dl = lower != null ? dM(items[lower].green, items[i].tee) + ((v - (nums[lower] as number)) - 1) * 250 : Infinity, dh = higher != null ? dM(items[i].green, items[higher].tee) + (((nums[higher] as number) - v) - 1) * 250 : Infinity;
        return Math.min(dl, dh); };
      const scored = permutations(slots, cands.length).map((p) => ({ p, t: p.reduce((s2, c, a2) => s2 + link(c, cands[a2]), 0), nw: p.filter((c) => c >= chains.length).length })).sort((x, y) => x.t - y.t);
      const sig = (q: number[]) => q.map((c) => (c < chains.length ? c : "new")).join(); // two unopened loops are the same choice
      const best = scored[0], second = scored.find((x) => sig(x.p) !== sig(best.p));
      if (!best || !Number.isFinite(best.t) || (second && second.t - best.t < Math.max(60, (best.t - best.nw * NEW) * 0.3))) { clear = false; break; }
      best.p.forEach((c, a2) => { if (c < chains.length) { chains[c].ix.push(cands[a2]); if (chains[c].key) placed.push(`hole ${v} carries no loop label; placed in "${labelOf.get(chains[c].key as string)}" by routing`); } else chains.push({ key: null, ix: [cands[a2]] }); });
    }
    const fresh = chains.filter((c) => !c.key);
    if (clear) {
      // stable names: unnamed loops ordered by the smallest OSM id among their holes (not by the provider's element order)
      const idv = (i: number) => { const v = Number(items[i].id); return Number.isFinite(v) ? v : i; };
      fresh.sort((a, b) => Math.min(...a.ix.map(idv)) - Math.min(...b.ix.map(idv)));
      for (const c of chains) if (c.key) c.ix.forEach((i) => { assign[i] = c.key; });
      if (fresh.length === 1 && !labelOf.size) { /* one loop after all */ }
      else fresh.forEach((c, ci) => { const key = `loop${ci + 1}`; labelOf.set(key, `loop ${ci + 1} (unnamed in OpenStreetMap; told apart by routing)`); srcOf.set(key, "routing"); c.ix.forEach((i) => { assign[i] = key; }); });
      notes.push(...placed.slice(0, 4));
      if (fresh.length >= 2 || (fresh.length && labelOf.size > fresh.length)) { how = labelOf.size > fresh.length ? "labels" : "routing"; notes.push(`${fresh.length} loop${fresh.length > 1 ? "s" : ""} with no label in OpenStreetMap ${fresh.length > 1 ? "were" : "was"} separated by routing continuity (green of n to tee of n+1)`); }
    } else { determined = false; how = "undetermined"; notes.push("mapped holes share numbers and nothing tells the loops apart (no label, and routing continuity is not clear at every step)"); }
  }
  // a duplicated number inside a labelled loop, repaired from the hole's own name when that fills a gap
  for (const key of labelOf.keys()) { const ix = items.map((_, i) => i).filter((i) => assign[i] === key);
    for (const d of dupIn(ix)) for (const i of ix.filter((j) => nums[j] === d)) { const m = items[i].nameNum; if (m != null && m !== d && !ix.some((j) => nums[j] === m)) { nums[i] = m; notes.push(`"${labelOf.get(key)}": a hole tagged ${d} is named hole ${m}; ${m} was otherwise missing, so the name is used`); break; } } }
  const mk = (key: string, label: string, source: HoleGroup["source"], ix: number[]): HoleGroup => { const present = [...new Set(ix.map((i) => nums[i]).filter((v): v is number => v != null))].sort((a, b) => a - b);
    const lo = present.length ? (present[0] >= 10 && present[present.length - 1] <= 18 ? 10 : 1) : 1, hi = present.length ? Math.max(present[present.length - 1], lo === 10 ? 18 : present.length > 9 ? 18 : 9) : 0;
    const missing: number[] = []; for (let v = lo; v <= hi; v++) if (!present.includes(v)) missing.push(v);
    const first = ix.slice().sort((a, b) => (nums[a] ?? 99) - (nums[b] ?? 99))[0];
    return { key, label, source, holes: ix.length, nums: present, missing, dup: dupIn(ix).sort((a, b) => a - b), idx: ix, start: first != null ? items[first].tee : null }; };
  const groups: HoleGroup[] = [];
  for (const [key, label] of labelOf) { const ix = items.map((_, i) => i).filter((i) => assign[i] === key); if (ix.length) groups.push(mk(key, label, srcOf.get(key) || "label", ix)); }
  const loose = open();
  if (loose.length) { if (groups.length) notes.push(`${loose.length} mapped hole${loose.length > 1 ? "s" : ""} could not be placed in any loop`); else groups.push(mk("", "all mapped holes", "single", loose)); }
  if (!n) how = "single";
  return { groups, assign, nums, determined, how, notes };
}
/** Does a nine / course name (a layout's "n:<nine>" part, or the distinguishing words of a course name) name this
 *  loop? Equal after normalising, or — for a one-letter loop ("N", "A") — the name's initial. */
export function groupMatchesName(g: { key: string; label: string }, name: string, opt?: { initial?: boolean }): boolean {
  const norm = (x: string) => deaccent(String(x || "").normalize("NFKC").toLowerCase()).replace(/[^\p{L}\p{N}]/gu, "");
  const GENERIC = /^(the|le|la|l|el|los|las|de|der|die|das|course|nine|nines|loop|parcours|platz|kurs|golf|club|links|holes?)$/;
  // compass words name nines and courses everywhere; they are compared in one spelling (a general lexicon, no course in it)
  const COMPASS: Record<string, string> = { north: "north", nord: "north", norte: "north", noord: "north", "北": "north", south: "south", sud: "south", sur: "south", sued: "south", zuid: "south", "南": "south",
    east: "east", est: "east", este: "east", ost: "east", oost: "east", "東": "east", "东": "east", west: "west", ouest: "west", oeste: "west", "西": "west" };
  const toks = (x: string) => (deaccent(String(x || "").normalize("NFKC").toLowerCase()).match(/[\p{L}\p{N}]+/gu) || []).map((t) => t.replace(/(コース|코스|球场|球場)$/u, "")).filter((t) => t && !GENERIC.test(t)).map((t) => COMPASS[t] || t);
  const a = norm(name), k = norm(g.key); if (!a || !k) return false;
  if (a === k) return true;
  const gt = toks(g.label), nt = toks(name); const gj = gt.join(""), nj = nt.join("");
  if (gj && nj && gj === nj) return true;
  // A one-letter loop ("N", "E", "A"): named by a compass word with that initial in the language it is written in
  // ("North" / "Nord" -> N, "Est" -> E, "Ouest" -> O). Any other word's initial is evidence ONLY for an explicit nine
  // name (opt.initial: a layout's "n:<nine>", where the caller also requires exactly one loop to match) — never for a
  // loose word of a course name, where a town or a marketing word would otherwise pick a nine by its first letter.
  const raw = (deaccent(String(name || "").normalize("NFKC").toLowerCase()).match(/[\p{L}\p{N}]+/gu) || []).map((t) => t.replace(/(コース|코스|球场|球場)$/u, "")).filter((t) => t && !GENERIC.test(t));
  if (k.length === 1) return nt.length === 1 && raw.length === 1 && nt[0].length > 1 && (COMPASS[raw[0]] ? raw[0][0] === k || nt[0][0] === k : !!opt?.initial && nt[0][0] === k);
  if (a.length === 1) return !!opt?.initial && gt.length === 1 && gt[0][0] === a;
  return false;
}

export type StructHole = { num: number | null; measurable: boolean; hasTee: boolean; hasGreen: boolean; greenSrc: string; teeSrc: string; twoNode: boolean; contained: boolean | null;
  linkToNextM: number | null; link: "ok" | "long" | "break" | null; reversedSuspect: boolean; notes: string[];
  /** P12R3 — metres the farther of tee / green lies beyond the nearest boundary edge (null = not measured) */ outsideM?: number | null;
  /** P12R3 — this hole's green is also another hole's green (same spot): it does not establish this hole's direction */ greenShared?: boolean };
export type StructEvidence = {
  holes: StructHole[]; count: number; numbered: number; complete: boolean; expected: number | null; duplicates: number[]; missing: number[]; unnumbered: number;
  measurable: number; contained: number | null; outside: number[]; links: number; longWalks: number[]; continuityBreaks: number[]; medianLinkM: number | null;
  reversed: number[]; shiftSuspect: number | null; swapSuspect: [number, number][]; missingTee: number[]; missingGreen: number[]; twoNode: number[];
  flags: string[]; ok: boolean };
const LINK_OK = 350, LINK_BREAK = 700; // metres from a green to the next tee: a normal walk / a long walk (crossings, a ride) / not the next hole
// metres from a point to a segment (local flat approximation; boundary edges are short)
const segMeters = (p: LL, a: LL, b: LL) => { const k = Math.cos((p[0] * Math.PI) / 180), x = (q: LL) => (q[1] - p[1]) * 111320 * k, y = (q: LL) => (q[0] - p[0]) * 110540;
  const ax = x(a), ay = y(a), bx = x(b), by = y(b), dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0; return Math.hypot(ax + t * dx, ay + t * dy); };
/** P12R3 — STRUCTURAL HOLD POLICY (general, any course; no scorecard needed). A structural finding is normally a
 *  suspicion for a person. Two findings are held on an UNVERIFIED map because the evidence is positive, not a guess:
 *    outside   the hole's tee or green lies at least OUT_HOLD_M beyond the nearest edge of the course boundary. A
 *              boundary drawn a little tight puts a tee a few metres out; a hole this far out is not on this course.
 *              Held only when the distance was MEASURED (boundary rings, or the parser's stamp): a bare "outside" flag
 *              with no distance is reported, not held.
 *    reversed  routing says the hole joins both neighbours far better turned round (see structuralEvidence: the two
 *              links together shrink by more than half and by more than the hole's own length), AND nothing mapped
 *              fixes its direction: the green is only the end of the drawn line (no green outline or pin), or the
 *              green it was given is ANOTHER hole's green (the same spot is two holes' green: a line drawn backwards
 *              ends at its own tee, which sits beside the previous green, and picks that green up). With a mapped
 *              green of its own the direction is known and the suspicion stays a report.
 *  Nothing is corrected or renumbered: the hole's guidance is withheld until a person fixes or verifies the map. */
export const OUT_HOLD_M = 100;
export function structuralHolds(s: StructEvidence | null | undefined): { num: number; why: "outside" | "reversed"; detail: string }[] {
  if (!s) return []; const out: { num: number; why: "outside" | "reversed"; detail: string }[] = [];
  // P12R3 (review) — ONE rule for a boundary drawn round only part of a course: a hole outside it that CONTINUES the
  // numbering and routing of the holes inside (hole n's green to hole n+1's tee within a normal walk, step by step
  // back to a contained hole) is this course's hole — the same evidence the parser used to recover it — and is not
  // held for being outside. A hole outside the boundary that routing does not join to the course is still held.
  const one = new Map<number, StructHole | null>(); for (const h of s.holes) if (h.num != null && Number.isFinite(h.num)) one.set(h.num, one.has(h.num) ? null : h);
  const joined = new Set<number>(); for (const [v, h] of one) if (h && h.contained !== false) joined.add(v);
  if (joined.size) for (let grew = true; grew; ) { grew = false; for (const [v, h] of one) { if (!h || joined.has(v)) continue;
    if ((joined.has(v - 1) && one.get(v - 1)?.link === "ok") || (joined.has(v + 1) && h.link === "ok")) { joined.add(v); grew = true; } } }
  for (const h of s.holes) { if (h.num == null || !Number.isFinite(h.num)) continue;
    if (h.contained === false && h.outsideM != null && h.outsideM >= OUT_HOLD_M && !(one.get(h.num) === h && joined.has(h.num))) out.push({ num: h.num, why: "outside", detail: `${h.outsideM} m outside the course boundary` });
    else if (h.reversedSuspect && (h.greenSrc === "end" || h.greenSrc === "none" || h.greenShared)) out.push({ num: h.num, why: "reversed", detail: h.greenShared ? "joins its neighbours only when turned round, and the green it ends at is another hole's green" : "joins its neighbours only when turned round, and no mapped green fixes its direction" }); }
  return out.sort((a, b) => a.num - b.num);
}
const inRing = (pt: LL, ring: LL[]) => { let inside = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const yi = ring[i][0], xi = ring[i][1], yj = ring[j][0], xj = ring[j][1]; if (((yi > pt[0]) !== (yj > pt[0])) && pt[1] < ((xj - xi) * (pt[0] - yi)) / (yj - yi) + xi) inside = !inside; } return inside; };
/**
 * Structural evidence of a hole map, independent of any scorecard: numbering (complete 1..N, duplicates, gaps), each
 * hole's own geometry (tee, green, how each was obtained), containment in the course boundary, and routing continuity
 * (the green of hole n lies near the tee of hole n+1 — up to 350 m is a normal walk, up to 700 m a long one, beyond
 * that the two are not consecutive holes). From the routing: a hole that fits better turned round (tee and green
 * swapped), two holes whose numbers fit better exchanged, and a numbering that looks shifted (a single break inside the
 * round while the last hole runs straight on into hole 1). Every finding is a suspicion for a person or a stricter
 * check; nothing here changes the map.
 *   opt.rings / opt.inner  the boundary (outer rings, holes cut out of it) for containment; otherwise each hole's own
 *                          `q.in` stamp from the parser is used; with neither, containment is null (not judged).
 */
export function structuralEvidence(map: any, opt?: { rings?: LL[][] | null; inner?: LL[][] | null; expected?: number | null }): StructEvidence {
  const src: any[] = Array.isArray(map) ? map : Array.isArray(map?.holes) ? map.holes : [];
  const rings = (opt?.rings || []).filter((r) => Array.isArray(r) && r.length >= 4), inner = (opt?.inner || []).filter((r) => Array.isArray(r) && r.length >= 4);
  const inside = (p: LL) => rings.some((r) => inRing(p, r)) && !inner.some((r) => inRing(p, r));
  const hs = src.map((h) => { const m = measureHole(h); const line: LL[] = Array.isArray(h?.line) ? h.line.filter(isLL) : [];
    const tee: LL | null = isLL(h?.tee) ? h.tee : line.length ? line[0] : null; const green: LL | null = isLL(h?.greenC) ? h.greenC : line.length > 1 ? line[line.length - 1] : null;
    const q = h?.q || {}; const greenSrc = String(q.g || (Array.isArray(h?.green) && h.green.length ? "area" : green ? "end" : "none")), teeSrc = String(q.t || (Array.isArray(h?.tees) && h.tees.length ? "area" : tee ? "end" : "none"));
    const contained: boolean | null = rings.length ? !!(tee && green && inside(tee) && inside(green)) : q.in === 1 ? true : q.in === 0 ? false : null;
    // how far outside: measured against the supplied rings, else the parser's own stamp (q.out); null = not measured
    const edgeM = (p: LL) => Math.min(...rings.map((r) => { let d = Infinity; for (let i = 0; i + 1 < r.length; i++) d = Math.min(d, segMeters(p, r[i], r[i + 1])); return d; }));
    const outsideM: number | null = contained !== false ? null : rings.length ? Math.round(Math.max(tee && !inside(tee) ? edgeM(tee) : 0, green && !inside(green) ? edgeM(green) : 0)) : Number.isFinite(Number(q.out)) && Number(q.out) >= 0 && q.out !== null && q.out !== undefined ? Number(q.out) : null;
    return { h, m, tee, green, num: m.ref, greenSrc, teeSrc, twoNode: line.length === 2, contained, outsideM, measurable: !!(m.lineYds && m.lineYds > 0) }; });
  const numbered = hs.filter((x) => x.num != null); const by = new Map<number, typeof hs>(); for (const x of numbered) { const a = by.get(x.num as number) || []; a.push(x); by.set(x.num as number, a); }
  const present = [...by.keys()].sort((a, b) => a - b); const duplicates = present.filter((v) => (by.get(v) as any[]).length > 1);
  const top = present.length ? present[present.length - 1] : 0; const expected = opt?.expected && opt.expected > 0 ? opt.expected : top ? (top <= 9 ? 9 : top <= 18 ? 18 : top) : null;
  const missing: number[] = []; if (expected) for (let v = 1; v <= expected; v++) if (!by.has(v)) missing.push(v);
  // routing over the numbered holes, one per number (a duplicated number has no defined successor)
  const one = (v: number) => { const a = by.get(v); return a && a.length === 1 ? a[0] : null; };
  const linkM = new Map<number, number>(); for (const v of present) { const a = one(v), b = one(v + 1); if (a && b && a.green && b.tee) linkM.set(v, geoMeters(a.green, b.tee)); }
  const lv = [...linkM.values()]; const med = lv.length ? medianOf(lv) : null;
  const cls = (d: number): "ok" | "long" | "break" => (d <= LINK_OK ? "ok" : d <= LINK_BREAK ? "long" : "break");
  const longWalks = [...linkM.entries()].filter(([, d]) => cls(d) === "long").map(([v]) => v), continuityBreaks = [...linkM.entries()].filter(([, d]) => cls(d) === "break").map(([v]) => v);
  // reversed: the hole joins its neighbours far better with tee and green exchanged
  const reversed: number[] = [];
  for (const v of present) { const x = one(v); if (!x || !x.tee || !x.green) continue; const p = one(v - 1), nx = one(v + 1); if (!p && !nx) continue;
    const asIs = (p && p.green ? geoMeters(p.green, x.tee) : 0) + (nx && nx.tee ? geoMeters(x.green, nx.tee) : 0), flip = (p && p.green ? geoMeters(p.green, x.green) : 0) + (nx && nx.tee ? geoMeters(x.tee, nx.tee) : 0);
    const len = geoMeters(x.tee, x.green); if (len > 60 && asIs - flip > Math.max(150, len * 0.9) && flip < asIs * 0.5) reversed.push(v); }
  // swapped pair: exchanging two numbers removes breaks the stored numbering has
  const swapSuspect: [number, number][] = [];
  const costWith = (f: (v: number) => number) => { let t = 0, bad = 0; for (const v of present) { const a = one(f(v)), b = by.has(v + 1) ? one(f(v + 1)) : null; if (a && b && a.green && b.tee) { const d = geoMeters(a.green, b.tee); t += d; if (d > LINK_OK) bad++; } } return { t, bad }; };
  const base = costWith((v) => v);
  if (base.bad >= 2 && !duplicates.length) { const sus = new Set<number>(); [...longWalks, ...continuityBreaks].forEach((v) => { sus.add(v); sus.add(v + 1); });
    const S = [...sus].filter((v) => by.has(v)).sort((a, b) => a - b);
    for (let i = 0; i < S.length; i++) for (let j = i + 1; j < S.length; j++) { const a = S[i], b = S[j]; const c = costWith((v) => (v === a ? b : v === b ? a : v)); if (c.bad <= base.bad - 2 && c.t < base.t * 0.75 && base.t - c.t > 500) swapSuspect.push([a, b]); } }
  // shifted numbering: one break inside the round, while the last hole runs straight into hole 1
  let shiftSuspect: number | null = null;
  if (expected && !missing.length && !duplicates.length && continuityBreaks.length === 1 && continuityBreaks[0] !== expected && !(expected === 18 && continuityBreaks[0] === 9)) {
    const last = one(expected), first = one(1); if (last && first && last.green && first.tee && geoMeters(last.green, first.tee) <= Math.min(LINK_OK, Math.max(150, (med || 150) * 2))) shiftSuspect = continuityBreaks[0]; } // the hole after the break looks like the real first hole: numbers are k too high
  const holes: StructHole[] = hs.map((x) => { const notes: string[] = []; const d = x.num != null && one(x.num) === x ? linkM.get(x.num) ?? null : null; const link = d == null ? null : cls(d);
    if (!x.tee) notes.push("no tee position"); if (!x.green) notes.push("no green position");
    if (x.greenSrc === "end") notes.push("no mapped green: the end of the hole line stands in for it"); if (x.greenSrc === "node") notes.push("green known as a point only (no outline)");
    if (x.teeSrc === "end") notes.push("no mapped tee box: the start of the hole line stands in for it");
    if (x.twoNode) notes.push("hole drawn as a straight two-point line (a dogleg would not be followed)");
    if (x.contained === false) notes.push(x.outsideM != null ? `tee or green lies ${x.outsideM} m outside the course boundary` : "tee or green lies outside the course boundary");
    if (link === "break") notes.push(`the next hole's tee is ${Math.round(d as number)} m from this green: not consecutive holes as numbered`); else if (link === "long") notes.push(`long walk to the next tee (${Math.round(d as number)} m)`);
    const rev = x.num != null && reversed.includes(x.num); if (rev) notes.push("joins its neighbours better with tee and green exchanged (drawn green-to-tee?)");
    if (x.h?.q?.rev) notes.push("the hole line was drawn green-to-tee in OpenStreetMap and has been turned round");
    return { num: x.num, measurable: x.measurable, hasTee: !!x.tee, hasGreen: !!x.green, greenSrc: x.greenSrc, teeSrc: x.teeSrc, twoNode: x.twoNode, contained: x.contained, outsideM: x.outsideM, greenShared: !!x.green && x.greenSrc !== "end" && x.greenSrc !== "none" && hs.some((o) => o !== x && !!o.green && geoMeters(o.green as LL, x.green as LL) < 15), linkToNextM: d == null ? null : Math.round(d), link, reversedSuspect: rev, notes }; });
  const judgedIn = hs.filter((x) => x.contained != null); const outside = hs.filter((x) => x.contained === false).map((x) => x.num ?? -1);
  const missingTee = hs.filter((x) => x.teeSrc === "end" || x.teeSrc === "none").map((x) => x.num ?? -1), missingGreen = hs.filter((x) => x.greenSrc === "end" || x.greenSrc === "none").map((x) => x.num ?? -1), twoNode = hs.filter((x) => x.twoNode).map((x) => x.num ?? -1);
  const unnumbered = hs.length - numbered.length; const complete = !!expected && !missing.length && !duplicates.length && !unnumbered && numbered.length === expected;
  const flags: string[] = [];
  if (duplicates.length) flags.push(`duplicate hole numbers: ${duplicates.join(", ")}`); if (missing.length) flags.push(`missing hole numbers: ${missing.join(", ")}`); if (unnumbered) flags.push(`${unnumbered} unnumbered`);
  if (continuityBreaks.length) flags.push(`routing breaks after hole ${continuityBreaks.join(", ")}`); if (reversed.length) flags.push(`possibly reversed: ${reversed.join(", ")}`);
  if (swapSuspect.length) flags.push(`possibly swapped: ${swapSuspect.map((p) => p.join("/")).join(", ")}`); if (shiftSuspect != null) flags.push(`numbering possibly shifted by ${shiftSuspect} (hole ${shiftSuspect + 1} looks like the first hole)`);
  if (outside.length) flags.push(`outside the boundary: ${outside.join(", ")}`);
  return { holes, count: hs.length, numbered: numbered.length, complete, expected, duplicates, missing, unnumbered, measurable: hs.filter((x) => x.measurable).length,
    contained: judgedIn.length ? judgedIn.filter((x) => x.contained).length : null, outside, links: linkM.size, longWalks, continuityBreaks, medianLinkM: med == null ? null : Math.round(med),
    reversed, shiftSuspect, swapSuspect, missingTee, missingGreen, twoNode, flags,
    ok: complete && !continuityBreaks.length && !reversed.length && !swapSuspect.length && shiftSuspect == null && !outside.length };
}
/** Compact structural summary for a hole-map response. */
export const structSummary = (s: StructEvidence) => ({ ok: s.ok, complete: s.complete, holes: s.count, dup: s.duplicates, missing: s.missing, breaks: s.continuityBreaks, long: s.longWalks, reversed: s.reversed, swapped: s.swapSuspect, shift: s.shiftSuspect, outside: s.outside, noTee: s.missingTee.length, noGreen: s.missingGreen.length, flags: s.flags.slice(0, 5), ...(structuralHolds(s).length ? { held: structuralHolds(s).map((x) => ({ hole: x.num, why: x.why, detail: x.detail })) } : {}) });

// ================================================================================================================
// GAP1(c) — NUMBERING INFERENCE. Mapped holes that carry no number (or loops that share numbers and that routing alone
// cannot separate) may be numbered from the AUTHORITATIVE card, and only when the evidence is decisive.
//
// Evidence, all of it measured, none of it invented:
//   yardage sequence   a hole placed at card number n costs |mapped length - card yards| / card yards; more than
//                      NUM_REL_MAX (35%) apart it cannot be that hole at all
//   par sequence       a par TAG in the map that disagrees with the card's par costs NUM_PAR_COST (a tag can be wrong,
//                      so it is evidence, not a veto)
//   routing            consecutive numbers cost the walk from the green of n to the tee of n+1, 0.1 per 100 m
//   start              when the caller knows where play starts (the clubhouse, a mapped first tee), hole 1's tee costs
//                      its distance from there at half that rate
//   existing numbers   a hole that has a number keeps it (it pins that position)
// Every complete numbering has a total cost. The search is exhaustive (branch and bound); if it had to be cut short the
// answer is "not decisive". A numbering is DECISIVE only when
//   1. it is the cheapest, and the next different numbering costs at least NUM_MARGIN (0.30) more. 0.30 is one hole
//      30% off its yardage, three holes 10% off, or 300 m of walking that should not be there: an alternative closer
//      than that is a real alternative. (The margin is absolute: the total always contains the course's real walks,
//      so a share of the total would mean nothing.)
//   2. its mean yardage difference per placed hole is at most NUM_FIT_MAX (8%): the best of several bad fits is not a fit;
//   3. no more than NUM_MAX_GAPS card numbers are left without a hole;
//   4. the numbering is a routing in its own right (numRouting): evidence the card had no part in.
// Otherwise nothing is numbered: the map stays as it was, guidance stays withheld for those holes, and the caller files
// the task with the measured margin. Geometry never changes the card.
export const NUM_MARGIN = 0.3, NUM_FIT_MAX = 0.08, NUM_REL_MAX = 0.35, NUM_PAR_COST = 0.25, NUM_MAX_GAPS = 3, NUM_NODE_CAP = 400000;
export type NumHole = { tee: LL | null; green: LL | null; len: number | null; par?: number | null; ref?: number | null };
export type NumCard = { num: number; par?: number | null; yards?: number | null };
export type NumInference = { nodes?: number; routing?: NumRouting; decisive: boolean; refs: (number | null)[]; /** the cheapest numbering found, decisive or not (for the report; never applied unless decisive) */ bestRefs?: (number | null)[]; best: number | null; second: number | null; margin: number | null; need: number | null; meanFit: number | null; complete: boolean; why: string };
const numFit = (h: NumHole, c: NumCard): number => {
  const y = Number(c.yards), l = Number(h.len); let cost = 0;
  if (Number.isFinite(y) && y > 0 && Number.isFinite(l) && l > 0) { const rel = Math.abs(l - y) / y; if (rel > NUM_REL_MAX) return Infinity; cost += rel; } else cost += 0.1; // nothing to compare: weak, never free
  if (h.par != null && c.par != null && Number(h.par) !== Number(c.par)) cost += NUM_PAR_COST;
  return cost;
};
const numLink = (a: NumHole, b: NumHole): number => { const d = dM(a.green, b.tee); return Number.isFinite(d) ? Math.min(d, 1500) / 1000 : 0.15; };
const numVerdict = (best: number, second: number | null, fitSum: number, placed: number, complete: boolean) => {
  void best; const need = NUM_MARGIN, margin = second == null ? null : second - best, meanFit = placed ? fitSum / placed : null;
  const why = !complete ? "the search was cut short: too many possible numberings to compare" : meanFit != null && meanFit > NUM_FIT_MAX ? `the best numbering is still ${(meanFit * 100).toFixed(1)}% off the card's yardages per hole (limit ${NUM_FIT_MAX * 100}%)`
    : margin != null && margin < need ? `another numbering fits nearly as well (margin ${margin.toFixed(2)}, needed ${need.toFixed(2)})` : "";
  return { decisive: !why, need: Math.round(need * 1000) / 1000, margin: margin == null ? null : Math.round(margin * 1000) / 1000, meanFit: meanFit == null ? null : Math.round(meanFit * 1000) / 1000, why };
};
/** Does a play order hold together as a ROUTING, with no reference to any scorecard? `order` is the holes in the order
 *  played (null = a card number with no hole); `all` is every mapped hole. For each green the walk to the next tee is
 *  compared with the walk to the NEAREST other tee:
 *    excess  the mean extra walk per link over the nearest tee;
 *    jumps   links longer than 150 m that pass a tee less than half as far away (2 x nearest + 50 m).
 *  Measured on real numbered OpenStreetMap courses (32 courses and nines, true order): excess at most 43 m per link,
 *  no jump on any nine and at most one on an eighteen (the turn). The wrong-course numberings that came within 8% of a
 *  card: excess 74 to 237 m and at least one jump, every one. A numbering is corroborated when excess is at most
 *  NUM_ROUTE_EXCESS (60 m) and there are no jumps (one allowed from 14 holes up). Fewer than four measurable links
 *  cannot corroborate anything. */
export const NUM_ROUTE_EXCESS = 60;
export type NumRouting = { ok: boolean; links: number; jumps: number; excess: number | null; why: string };
export function numRouting(order: (NumHole | null)[], all: NumHole[]): NumRouting {
  let links = 0, jumps = 0, extra = 0;
  for (let p = 0; p + 1 < order.length; p++) { const a = order[p], b = order[p + 1]; if (!a || !b) continue;
    const d = dM(a.green, b.tee); if (!Number.isFinite(d)) continue;
    let near = Infinity; for (const x of all) { if (x === a) continue; const e = dM(a.green, x.tee); if (Number.isFinite(e) && e < near) near = e; }
    if (!Number.isFinite(near)) continue;
    links++; extra += Math.max(0, d - near); if (d > 150 && d > 2 * near + 50) jumps++; }
  if (links < 4) return { ok: false, links, jumps, excess: null, why: "too few tees and greens are mapped to check that the numbering is a routing" };
  const excess = Math.round(extra / links), allow = order.filter(Boolean).length >= 14 ? 1 : 0;
  const ok = excess <= NUM_ROUTE_EXCESS && jumps <= allow;
  return { ok, links, jumps, excess, why: ok ? "" : `the numbering that fits the card is not how the holes connect on the ground (${jumps} of ${links} walks pass a much nearer tee; ${excess} m further than the nearest tee per hole, limit ${NUM_ROUTE_EXCESS} m)` };
}
/** Number the holes of ONE course from its card (see the block comment above). `holes[i].ref` pins a hole. */
export function inferNumbering(holes: NumHole[], card: NumCard[], opt?: { start?: LL | null }): NumInference {
  const rows = (Array.isArray(card) ? card : []).filter((c) => Number.isInteger(Number(c?.num))).slice().sort((a, b) => Number(a.num) - Number(b.num));
  const none = (why: string): NumInference => ({ decisive: false, refs: holes.map((h) => (h.ref != null ? h.ref : null)), best: null, second: null, margin: null, need: null, meanFit: null, complete: true, why });
  const N = rows.length, n = holes.length;
  if (N < 3 || !n) return none("no card to number from");
  if (n > N) return none(`more holes are mapped (${n}) than the card has (${N})`);
  if (N - n > NUM_MAX_GAPS) return none(`${N - n} of the card's ${N} holes are not mapped: too few to fix the order`);
  if (rows.filter((c) => Number(c.yards) > 0).length < Math.ceil(N * 0.8)) return none("the card gives too few yardages to number from");
  const pos = new Map<number, number>(); rows.forEach((c, p) => pos.set(Number(c.num), p));
  const pin: (number | null)[] = new Array(N).fill(null); const free: number[] = [];
  for (let i = 0; i < n; i++) { const r = holes[i].ref; if (r == null) { free.push(i); continue; } const p = pos.get(Number(r)); if (p == null || pin[p] != null) return none("the numbers already on the map do not sit on this card one to one"); pin[p] = i; }
  if (!free.length) return none("every mapped hole already has a number");
  const fit = holes.map((h) => rows.map((c) => numFit(h, c)));
  // lower bound: the cheapest hole each open position could still take (0 when it may stay empty)
  const minAt = rows.map((_, p) => (pin[p] != null ? fit[pin[p] as number][p] : Math.min(...free.map((i) => fit[i][p]))));
  for (let p = 0; p < N; p++) if (pin[p] != null && !Number.isFinite(minAt[p])) return none(`the hole numbered ${rows[p].num} on the map cannot be the card's hole ${rows[p].num}`);
  const gaps0 = N - n; let best = Infinity, second = Infinity, bestAt: number[] | null = null, bestFit = 0, nodes = 0, complete = true;
  // Before any search: the closest these holes can come to the card's yardages at all (one-to-one, routing ignored).
  // If even that is over the limit, no numbering can be accepted and nothing more is computed (another course's card).
  { const BIG = 9, relOf = (i: number, p: number) => { if (pin[p] != null && pin[p] !== i) return BIG; if (holes[i].ref != null && pin[p] !== i) return BIG; const y = Number(rows[p].yards), l = Number(holes[i].len); if (!(y > 0) || !(l > 0)) return 0; const r = Math.abs(l - y) / y; return r > NUM_REL_MAX ? BIG : r; };
    const M = rows.map((_, p) => Array.from({ length: N }, (_x, i) => (i < n ? relOf(i, p) : pin[p] != null ? BIG : 0))); const asg = hungarian(M); const tot = asg.reduce((a, c, p) => a + M[p][c], 0);
    if (tot >= BIG) return none("no numbering of these holes fits the card's yardages");
    if (tot / n > NUM_FIT_MAX) return { ...none(`the closest any numbering comes to the card's yardages is ${((tot / n) * 100).toFixed(1)}% per hole (limit ${NUM_FIT_MAX * 100}%)`), meanFit: Math.round((tot / n) * 1000) / 1000 }; }
  const minIn = holes.map((h, i) => Math.min(...holes.map((x, j) => (j === i ? Infinity : numLink(x, h)))));
  const at: number[] = new Array(N).fill(-1), used = new Uint8Array(n), placed = new Uint8Array(n);
  const lb = (p: number, g: number) => { if (!g) { let s = 0; for (let q = p; q < N; q++) s += minAt[q];
      if (!gaps0 && n > 1) { let w = 0, mx = 0; for (let i = 0; i < n; i++) if (!placed[i]) { w += minIn[i]; if (minIn[i] > mx) mx = minIn[i]; } s += p === 0 ? w - mx : w; } // every hole still to come is walked to from some green
      return s; } const v: number[] = []; for (let q = p; q < N; q++) v.push(pin[q] != null ? Infinity : minAt[q]); const fixed = v.filter((x) => x === Infinity).length; let s = 0; for (let q = p; q < N; q++) if (pin[q] != null) s += minAt[q]; const open = v.filter((x) => x !== Infinity).sort((a, b) => a - b); for (let k = 0; k < open.length - g; k++) s += open[k]; void fixed; return s; };
  const start = opt?.start || null;
  const go = (p: number, g: number, cost: number, fitSum: number) => {
    if (cost + lb(p, g) >= second) return; if (++nodes > NUM_NODE_CAP) { complete = false; return; }
    if (p === N) { if (cost < best) { second = best; best = cost; bestAt = at.slice(); bestFit = fitSum; } else if (cost < second) second = cost; return; }
    const place = (i: number) => { const f = fit[i][p]; if (!Number.isFinite(f)) return; let c = cost + f;
      if (p > 0 && at[p - 1] >= 0) c += numLink(holes[at[p - 1]], holes[i]);
      if (p === 0 && start) { const d = dM(start, holes[i].tee); if (Number.isFinite(d)) c += (Math.min(d, 1500) / 1000) * 0.5; }
      at[p] = i; placed[i] = 1; go(p + 1, g, c, fitSum + (Number.isFinite(Number(holes[i].len)) && Number(rows[p].yards) > 0 ? Math.abs(Number(holes[i].len) - Number(rows[p].yards)) / Number(rows[p].yards) : 0)); at[p] = -1; placed[i] = 0; };
    if (pin[p] != null) { place(pin[p] as number); return; }
    const cands = free.filter((i) => !used[i] && Number.isFinite(fit[i][p])).sort((a, b) => fit[a][p] - fit[b][p]);
    for (const i of cands) { used[i] = 1; place(i); used[i] = 0; if (!complete) return; }
    if (g > 0) { at[p] = -1; go(p + 1, g - 1, cost, fitSum); }
  };
  go(0, gaps0, 0, 0);
  if (!bestAt) return { ...none(complete ? "no numbering of these holes fits the card's yardages" : "the search was cut short: too many possible numberings to compare"), complete };
  const v = numVerdict(best, Number.isFinite(second) ? second : null, bestFit, n, complete);
  // 4. ROUTING must agree by itself. The yardages chose this numbering, so a fit to the same yardages proves nothing
  //    more; how the holes connect on the ground is evidence the card had no part in. See numRouting.
  const routing = numRouting((bestAt as number[]).map((i) => (i >= 0 ? holes[i] : null)), holes);
  if (v.decisive && !routing.ok) { v.decisive = false; v.why = routing.why; }
  const refs: (number | null)[] = holes.map((h) => (h.ref != null ? h.ref : null)); if (v.decisive) (bestAt as number[]).forEach((i, p) => { if (i >= 0) refs[i] = Number(rows[p].num); });
  const bestRefs: (number | null)[] = holes.map(() => null); (bestAt as number[]).forEach((i, p) => { if (i >= 0) bestRefs[i] = Number(rows[p].num); });
  return { nodes, routing, decisive: v.decisive, refs, bestRefs, best: Math.round(best * 1000) / 1000, second: Number.isFinite(second) ? Math.round(second * 1000) / 1000 : null, margin: v.margin, need: v.need, meanFit: v.meanFit, complete, why: v.why };
}
/** Which of several holes that share a number belongs to THIS card's loop, when routing alone could not separate the
 *  loops (unlabelled adjacent nines). `items[i].num` is the number the map gives (1-9 for each nine); `card` is the
 *  nine (or eighteen whose numbers the map carries) being played. One hole is chosen per card number so that yardage,
 *  par tag and green-to-next-tee routing together cost least; the same margin rule decides (see above). */
export function pickLoopByCard(items: (NumHole & { num: number | null })[], card: NumCard[], opt?: { numOf?: (cardNum: number) => number }): NumInference & { pick: number[] } {
  const rows = (Array.isArray(card) ? card : []).filter((c) => Number.isInteger(Number(c?.num))).slice().sort((a, b) => Number(a.num) - Number(b.num));
  const none = (why: string) => ({ decisive: false, refs: items.map(() => null), best: null, second: null, margin: null, need: null, meanFit: null, complete: true, why, pick: [] as number[] });
  if (rows.length < 3) return none("no card to choose a loop from");
  const layer = rows.map((c) => { const want = opt?.numOf ? opt.numOf(Number(c.num)) : Number(c.num); return items.map((x, i) => (x.num === want ? i : -1)).filter((i) => i >= 0 && Number.isFinite(numFit(items[i], c))); });
  if (layer.some((l) => !l.length)) return none(`no mapped hole can be the card's hole ${rows[layer.findIndex((l) => !l.length)].num}`);
  // Viterbi over the card numbers, keeping the two cheapest ways to reach each candidate
  type St = { b: number; s: number; from: number; fit: number };
  let prev: St[] = layer[0].map((i) => ({ b: numFit(items[i], rows[0]), s: Infinity, from: -1, fit: 0 })); const back: number[][] = [layer[0].map(() => -1)];
  const rel = (i: number, p: number) => (Number(items[i].len) > 0 && Number(rows[p].yards) > 0 ? Math.abs(Number(items[i].len) - Number(rows[p].yards)) / Number(rows[p].yards) : 0);
  prev.forEach((st, k) => { st.fit = rel(layer[0][k], 0); });
  for (let p = 1; p < rows.length; p++) { const cur: St[] = []; const bk: number[] = [];
    layer[p].forEach((i) => { const f = numFit(items[i], rows[p]); let b = Infinity, s = Infinity, from = -1, fitv = 0;
      prev.forEach((q, k) => { const step = numLink(items[layer[p - 1][k]], items[i]) + f; for (const c of [q.b + step, q.s + step]) { if (c < b) { s = b; b = c; if (c === q.b + step) { from = k; fitv = q.fit + rel(i, p); } } else if (c < s) s = c; } });
      cur.push({ b, s, from, fit: fitv }); bk.push(from); });
    prev = cur; back.push(bk); }
  let bi = 0; prev.forEach((q, k) => { if (q.b < prev[bi].b) bi = k; }); const best = prev[bi].b; const second = Math.min(prev[bi].s, ...prev.filter((_, k) => k !== bi).map((q) => q.b));
  const pick: number[] = new Array(rows.length); let k = bi; for (let p = rows.length - 1; p >= 0; p--) { pick[p] = layer[p][k]; k = back[p][k]; }
  const v = numVerdict(best, Number.isFinite(second) ? second : null, prev[bi].fit, rows.length, true);
  const refs: (number | null)[] = items.map(() => null); if (v.decisive) pick.forEach((i, p) => { refs[i] = Number(rows[p].num); });
  return { decisive: v.decisive, refs, best: Math.round(best * 1000) / 1000, second: Number.isFinite(second) ? Math.round(second * 1000) / 1000 : null, margin: v.margin, need: v.need, meanFit: v.meanFit, complete: true, why: v.why, pick };
}
