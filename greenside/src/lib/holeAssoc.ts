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

export type LL = [number, number]; // [lat, lng]
export type CardHole = { num: number; par?: number | null; yards?: number | null; yardsMin?: number | null; yardsMax?: number | null };
export type HoleMeasure = { ref: number | null; straightYds: number | null; lineYds: number | null; teeYds: number[]; bearing: number | null; bend: number; osmPar: number | null; hasGreen: boolean; hasTee: boolean };
export type HoleVerdict = "fits" | "loose" | "fails" | "unknown";
export type HoleEvidence = { num: number; ref: number | null; par: number | null; cardMin: number | null; cardMax: number | null; lineYds: number | null; straightYds: number | null; verdict: HoleVerdict; cost: number; notes: string[] };
export type AssocStatus = "ok" | "review" | "mismatch" | "unknown";
export type AssocReport = {
  status: AssocStatus; confidence: number; holes: HoleEvidence[]; issues: string[];
  storedCost: number; bestCost: number; fails: number; measured: number;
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
  const bend = straight && along && straight > 0 ? Math.max(0, along / straight - 1) : 0;
  const ref = Number.isFinite(Number(h?.ref)) && h?.ref != null ? Number(h.ref) : null;
  const osmPar = Number.isFinite(Number(h?.osmPar ?? h?.par)) && (h?.osmPar ?? h?.par) != null ? Number(h.osmPar ?? h.par) : null;
  return { ref, straightYds: straight == null ? null : Math.round(straight), lineYds: along == null ? null : Math.round(along), teeYds: teeYds.sort((a, b) => a - b),
    bearing: tee && green ? Math.round(bearingDeg(tee, green)) : null, bend: Math.round(bend * 100) / 100, osmPar, hasGreen: isLL(h?.greenC) || (Array.isArray(h?.green) && h.green.length > 0), hasTee: !!tee };
}

/** The card's yardage range for a hole across every tee that prints one. */
export function cardRange(c: CardHole): { min: number | null; max: number | null } {
  const v = [c.yardsMin, c.yardsMax, c.yards].map(Number).filter((x) => Number.isFinite(x) && x > 0);
  return v.length ? { min: Math.min(...v), max: Math.max(...v) } : { min: null, max: null };
}
/** Build per-hole card rows (par + yardage range over all tees) from a catalog record's holes/tees. */
export function cardFromRecord(holes: any[], tees?: any[] | null): CardHole[] {
  const out = new Map<number, CardHole>();
  const add = (h: any) => {
    const num = Number(h?.num); if (!Number.isInteger(num) || num < 1) return;
    const row = out.get(num) || { num, par: null, yardsMin: null, yardsMax: null };
    const par = Number(h?.par); if (row.par == null && Number.isInteger(par) && par >= 3 && par <= 6) row.par = par;
    const y = Number(h?.yards); if (Number.isFinite(y) && y > 0) { row.yardsMin = row.yardsMin == null ? y : Math.min(row.yardsMin, y); row.yardsMax = row.yardsMax == null ? y : Math.max(row.yardsMax, y); }
    out.set(num, row);
  };
  (Array.isArray(holes) ? holes : []).forEach(add);
  for (const t of Array.isArray(tees) ? tees : []) (Array.isArray(t?.holes) ? t.holes : []).forEach(add);
  return [...out.values()].sort((a, b) => a.num - b.num);
}

// Length a hole of a given par can plausibly play, in yards, over every tee from the most forward to the tips. Wide on
// purpose: these bounds only catch a hole that cannot be that par at all (a 130-yard "par 4", a 320-yard "par 5").
const PAR_BAND: Record<number, [number, number]> = { 3: [50, 300], 4: [185, 560], 5: [345, 720], 6: [500, 900] };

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

/** Validate a whole mapped course against a whole scorecard. `card` is the played layout's holes, in play order. */
export function assocReport(mapHoles: any[], card: CardHole[]): AssocReport {
  const cardRows = (Array.isArray(card) ? card : []).filter((c) => Number.isInteger(Number(c?.num)));
  const ms = (Array.isArray(mapHoles) ? mapHoles : []).map(measureHole);
  const issues: string[] = [];
  const empty = (status: AssocStatus, why: string): AssocReport => ({ status, confidence: 0, holes: [], issues: [why], storedCost: 0, bestCost: 0, fails: 0, measured: 0, suggestion: null });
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
    const m = (byRef.get(Number(c.num)) || [])[0]; const r = cardRange(c); const par = Number.isInteger(Number(c.par)) ? Number(c.par) : null;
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
  let status: AssocStatus;
  if (nJ < Math.max(3, Math.ceil(cardRows.length / 3))) { status = "unknown"; issues.push("not enough measurable holes to validate the map"); }
  else if (fails >= Math.max(2, Math.ceil(nJ * 0.2)) || (fails >= 1 && suggestion)) status = "mismatch";
  else if (fails >= 1 || loose >= Math.max(2, Math.ceil(nJ * 0.25)) || dups.length || missing.length || unnumbered) status = "review";
  else status = "ok";
  if (status === "mismatch" && !suggestion) issues.push(`${fails} of ${nJ} mapped holes cannot be the scorecard hole with the same number (likely another course's or layout's holes)`);
  const yardJudged = holes.filter((h) => h.cardMin != null && h.verdict !== "unknown").length;
  // Confidence: how well it fits, discounted when the only evidence is par (no yardages to compare).
  const confidence = status === "unknown" ? 0 : Math.max(0, Math.min(1, (1 - storedCost * 1.6) * (0.55 + 0.45 * (yardJudged / Math.max(1, cardRows.length))) * (nJ / cardRows.length)));
  return { status, confidence: Math.round(confidence * 100) / 100, holes, issues, storedCost: Math.round(storedCost * 1000) / 1000, bestCost: Math.round(bestCost * 1000) / 1000, fails, measured: nJ, suggestion };
}

/** Compact result for a hole-map response (the golfer never sees per-hole evidence). */
export const assocSummary = (r: AssocReport) => ({ status: r.status, confidence: r.confidence, fails: r.fails, measured: r.measured, issues: r.issues.slice(0, 4) });

/** P12R §1 — the card holes whose own geometry cannot be trusted even when the course as a whole passes: the mapped
 *  hole fails this card hole, or its number is mapped twice. (An unmapped hole simply has no geometry to show.) */
export function holesToHold(r: AssocReport | null | undefined): number[] {
  if (!r) return [];
  const dup = new Set<number>(); for (const i of r.issues) { const m = /^duplicate mapped hole numbers?: (.+)$/.exec(i); if (m) m[1].split(",").forEach((x) => dup.add(Number(x.trim()))); }
  return r.holes.filter((h) => h.verdict === "fails" || dup.has(h.num)).map((h) => h.num).sort((a, b) => a - b);
}
/** verified = a person checked it · conflicting = cannot be this scorecard · incomplete = holes missing or too little
 *  to judge · plausible = fits the scorecard, never checked by a person. ("unavailable" = no map at all; "unchecked" =
 *  no scorecard to compare against.) */
export type GeoState = "verified" | "plausible" | "incomplete" | "conflicting" | "unavailable" | "unchecked";
export function geoStateOf(r: AssocReport | null | undefined, verified: boolean): GeoState {
  if (verified) return "verified";
  if (!r) return "unchecked";
  if (r.status === "mismatch") return "conflicting";
  if (r.status === "unknown" || r.holes.some((h) => h.ref == null)) return "incomplete";
  return "plausible";
}
/** Should GPS guidance from this map be withheld? Only a clear mismatch on an unverified map. */
export const guidanceWithheld = (r: AssocReport | null | undefined, verified: boolean) => !!r && r.status === "mismatch" && !verified;

// ---- P12 round 3 — validation bound to exact revisions ----
// A validation verdict is a statement about ONE scorecard and ONE geometry, judged by ONE version of this engine. It is
// only honoured while all three still match; otherwise the map is validated again before it is served as validated.
//   cardRevOf   content revision of a catalog scorecard (holes + every tee's rows). Any change to par, stroke index,
//               yardage, hole numbering, nines or tees changes it; nothing else does.
//   geoSigOf    signature of stored hole geometry: numbers, tee, green centre and every centerline point (to ~1 m).
//   ASSOC_ENGINE bumped whenever holeFit / assocReport classify differently.
export const ASSOC_ENGINE = 3;
const fnv = () => { let h = 2166136261 >>> 0; return { str(s: string) { for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } }, out: () => h.toString(36) }; };
export function cardRevOf(holes: any[] | null | undefined, tees?: any[] | null): string {
  const f = fnv(); const row = (h: any) => `${String(h?.nine ?? "")}#${Number(h?.num) || 0}:${Number(h?.par) || 0}:${Number(h?.si) || 0}:${Number(h?.yards) || 0};`;
  const hs = Array.isArray(holes) ? holes : [];
  f.str(`h${hs.length}|`); for (const h of hs) f.str(row(h));
  const ts = (Array.isArray(tees) ? tees : []).filter((t) => t && typeof t === "object").map((t) => `${String(t.name ?? "")}=${(Array.isArray(t.holes) ? t.holes : []).map(row).join("")}`).sort();
  f.str(`t${ts.length}|`); for (const t of ts) f.str(t + "/");
  return `c${hs.length}-${f.out()}`;
}
export function geoSigOf(mapHoles: any[] | null | undefined): string {
  const f = fnv(); const r5 = (v: any) => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 1e5) : "x");
  const pt = (p: any) => (Array.isArray(p) && p.length >= 2 ? `${r5(p[0])},${r5(p[1])}` : "-");
  const hs = (Array.isArray(mapHoles) ? mapHoles : []).map((h) => `${h?.ref == null ? "?" : Number(h.ref)}|${pt(h?.tee)}|${pt(h?.greenC)}|${(Array.isArray(h?.line) ? h.line : []).map(pt).join(" ")}`).sort();
  for (const s of hs) f.str(s + ";");
  return `g${hs.length}-${f.out()}`;
}
/** The stored validation stamp of a shared map: what it was judged against, and the verdict. */
export type MapValidation = { cardRev: string; geoSig: string; engine: number; status: AssocStatus; hold: number[]; at: number };
export const validationCurrent = (v: Partial<MapValidation> | null | undefined, cardRev: string | null, geoSig: string | null) =>
  !!v && !!cardRev && !!geoSig && v.cardRev === cardRev && v.geoSig === geoSig && v.engine === ASSOC_ENGINE;
/** An administrator's resolution of one contradicted hole on a verified map: honoured only for the exact scorecard
 *  revision and geometry it was made against. */
export type HoleResolution = { hole: number; cardRev: string; geoSig: string; by: string; reason: string; evidence: string; at: number };
export const activeResolutions = (list: HoleResolution[] | null | undefined, cardRev: string | null, geoSig: string | null): number[] =>
  [...new Set((Array.isArray(list) ? list : []).filter((r) => r && r.cardRev === cardRev && r.geoSig === geoSig && Number.isInteger(Number(r.hole))).map((r) => Number(r.hole)))].sort((a, b) => a - b);

// ---- P12 round 3 — one description of what is wrong with a course's map (for the Mapping Center) ----
// Pure: derived only from what a hole-map response / saved-map record already carries. It decides nothing and changes
// nothing; a task queue can be built on the codes. Severity: "block" = guidance from this map (or this hole) must not be
// shown as it stands · "review" = a person should look · "info" = context.
export type MapIssueCode =
  | "map-missing"            // no map: OpenStreetMap answered and has no golf geometry here (genuinely absent)
  | "provider-outage"        // no map: no geometry source could be reached (retry; says nothing about the course)
  | "card-absent"            // the catalog has no scorecard for this course
  | "card-not-authoritative" // a scorecard exists but came from a golfer (round / scan / custom): it validates nothing
  | "card-incomplete"        // authoritative scorecard with holes that have no par, or too few holes to judge
  | "layout-unvalidated"     // a selection of nines: not validated hole by hole yet
  | "hole-missing"           // a scorecard hole with no mapped hole
  | "hole-unnumbered"        // mapped holes that carry no hole number
  | "tee-missing" | "green-missing"
  | "hole-fails-card"        // this mapped hole cannot be the scorecard hole with its number
  | "duplicate-number"       // a hole number mapped more than once
  | "ambiguous-build"        // the automatic build blended several courses / nines (duplicate numbers in the chosen ground)
  | "course-mismatch"        // the geometry as a whole cannot be this scorecard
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
};
export function mapIssues(i: MapIssueInput): MapIssue[] {
  const out: MapIssue[] = []; const add = (code: MapIssueCode, severity: MapIssue["severity"], detail: string, hole?: number) => out.push(hole == null ? { code, severity, detail } : { code, severity, hole, detail });
  const cs = i.cardState || (i.card && i.card.length ? "authoritative" : "absent");
  if (cs === "absent") add("card-absent", "review", "no scorecard in the catalog: the map cannot be validated");
  else if (cs === "not-authoritative") add("card-not-authoritative", "review", "the only scorecard came from a golfer; it validates nothing");
  else if (cs === "layout") add("layout-unvalidated", "info", "a selection of nines is not validated hole by hole yet");
  const card = cs === "authoritative" && Array.isArray(i.card) ? i.card : null;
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
  }
  if (!card || card.length < 3) {
    const un = m.holes.filter((h: any) => !Number.isFinite(Number(h?.ref)) || h?.ref == null).length;
    if (un) add("hole-unnumbered", "review", `${un} mapped hole${un > 1 ? "s have" : " has"} no hole number`);
    return out;
  }
  const rep = assocReport(m.holes, card); const resolved = new Set((i.resolved || []).map(Number));
  const dup = new Set<number>(); for (const s of rep.issues) { const x = /^duplicate mapped hole numbers?: (.+)$/.exec(s); if (x) x[1].split(",").forEach((v) => dup.add(Number(v.trim()))); }
  if (rep.issues.some((s) => /no hole number$/.test(s))) add("hole-unnumbered", "review", rep.issues.find((s) => /no hole number$/.test(s)) as string);
  for (const h of rep.holes) {
    if (h.ref == null) { add("hole-missing", "review", "no mapped hole for this scorecard hole", h.num); continue; }
    const bad = h.verdict === "fails" || dup.has(h.num);
    if (dup.has(h.num)) add("duplicate-number", i.verified ? "review" : "block", "this hole number is mapped more than once", h.num);
    if (h.verdict === "fails") add("hole-fails-card", i.verified ? "review" : "block", h.notes.join("; ") || "cannot be this scorecard hole", h.num);
    if (bad && i.verified) {
      if (resolved.has(h.num)) add("verified-conflict-resolved", "info", "an administrator resolved this conflict for the current scorecard and geometry", h.num);
      else add("verified-conflict", "block", "the verified map and the official scorecard disagree on this hole: guidance is withheld until an administrator resolves it", h.num);
    }
  }
  if (rep.status === "mismatch" && !i.verified) add("course-mismatch", "block", rep.issues[rep.issues.length - 1] || "the geometry cannot be this scorecard");
  if (rep.suggestion) add("numbering-suggestion", "review", rep.suggestion.detail);
  return out;
}
