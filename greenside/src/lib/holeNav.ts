// B-4 — intelligent hole progression + geometry QA/QC (pure, unit-tested). Round.tsx owns the GPS watch and
// the scorecard; this module turns a position + the loaded hole map into (a) a *suggestion* of which hole the
// golfer is on, and (b) a data-integrity read of the map geometry against the scorecard. Both are advisory:
// the golfer's manual hole navigation always wins, and par/yardage are never rewritten from geometry.

export type LatLon = [number, number]; // [lat, lon] (OSM order, as /api/holemap returns)
export type MapHole = { ref: number | null; tee?: number[] | null; greenC?: number[] | null; teeToGreenYds?: number };
export type CardHole = { num: number; par?: number | null; yards?: number | null; si?: number | null };

const R = 6371000;
export function metersBetween(a: LatLon, b: LatLon): number {
  const toR = Math.PI / 180;
  const dLat = (b[0] - a[0]) * toR, dLon = (b[1] - a[1]) * toR;
  const la1 = a[0] * toR, la2 = b[0] * toR;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
}
export const metersToYds = (m: number) => m * 1.0936133;

// The closest distance (yds) from a position to any mapped part of a hole (its tee or its green center).
// Holes with neither point are skipped. Returns null when nothing on the hole is mapped.
function holeProximityYds(pos: LatLon, h: MapHole): number | null {
  const pts: LatLon[] = [];
  if (Array.isArray(h.tee) && h.tee.length >= 2) pts.push([h.tee[0], h.tee[1]]);
  if (Array.isArray(h.greenC) && h.greenC.length >= 2) pts.push([h.greenC[0], h.greenC[1]]);
  if (!pts.length) return null;
  return Math.min(...pts.map((p) => metersToYds(metersBetween(pos, p))));
}

export type NearestResult = { num: number; yds: number; secondYds: number | null; confident: boolean } | null;

// Which hole is the golfer on? The nearest hole by proximity to its tee/green. "confident" requires the
// nearest to be plausibly on-course (within ON_HOLE_YDS of a mapped point) AND clearly nearer than the
// runner-up (a margin), so adjacent tees/greens don't cause flip-flopping.
const ON_HOLE_YDS = 260;      // you're plausibly "on" a hole within this of its tee or green
const MARGIN_RATIO = 1.6;     // nearest must be this much closer than the runner-up to be confident
const MARGIN_YDS = 70;        // ...or at least this many yards closer
export function nearestHole(pos: LatLon, holes: MapHole[]): NearestResult {
  const scored = (holes || [])
    .filter((h) => h && Number.isFinite(Number(h.ref)))
    .map((h) => ({ num: Number(h.ref), d: holeProximityYds(pos, h) }))
    .filter((x) => x.d != null)
    .sort((a, b) => (a.d as number) - (b.d as number));
  if (!scored.length) return null;
  const best = scored[0], second = scored[1] || null;
  const nearYds = best.d as number;
  const secondYds = second ? (second.d as number) : null;
  const clear = secondYds == null || secondYds >= nearYds * MARGIN_RATIO || secondYds - nearYds >= MARGIN_YDS;
  const confident = nearYds <= ON_HOLE_YDS && clear;
  return { num: best.num, yds: Math.round(nearYds), secondYds: secondYds == null ? null : Math.round(secondYds), confident };
}

// Should we SUGGEST moving to a different hole? Only when the nearest hole is confident, differs from the
// hole the golfer is currently on, and hasn't been dismissed for this position. Never auto-switches — the
// caller shows a chip the golfer taps (advance) or dismisses (adds to `dismissed`). Returns the suggested
// hole number, or null.
export function suggestAdvance(opts: { pos: LatLon; holes: MapHole[]; currentNum: number; dismissed?: number[]; layoutNums?: number[] }): number | null {
  const n = nearestHole(opts.pos, opts.holes);
  if (!n || !n.confident) return null;
  if (n.num === opts.currentNum) return null;
  if ((opts.dismissed || []).includes(n.num)) return null;
  // Restrict to the actual selected layout (e.g. a front-nine round only plays holes 1–9, even if the map
  // carries all 18). Never suggest a hole the golfer isn't playing.
  if (opts.layoutNums && !opts.layoutNums.includes(n.num)) return null;
  return n.num;
}

// Repeated-observation confirmation (B4 correction): require the SAME confident nearest-hole on two
// consecutive GPS reads before acting, so one noisy fix near an adjacent tee doesn't fire a suggestion.
// Pure and testable: the caller keeps {candidate, count} between reads and passes them back in.
export function confirmRepeat(prev: { candidate: number | null; count: number }, candidate: number | null, needed = 2): { candidate: number | null; count: number; confirmed: boolean } {
  if (candidate == null) return { candidate: null, count: 0, confirmed: false };
  const count = prev.candidate === candidate ? prev.count + 1 : 1;
  return { candidate, count, confirmed: count >= needed };
}

// ---- Geometry QA/QC (owner priority #3) ---------------------------------------------------------------
// Compare the MAPPED tee->green distance against the scorecard yardage, per hole. Never rewrites par or
// yardage — it only classifies, so a golfer (or, later, a course manager) can verify. States:
//   verified     — a human-verified map exists for this hole (provenance flag) and is consistent
//   consistent   — mapped distance is within tolerance of the card yardage
//   unknown       — no mapped geometry for this hole yet (nothing to check — not an error)
//   conflicting  — mapped distance disagrees materially with the card (possible bad par/yardage OR bad map)
export type GeometryStatus = "verified" | "consistent" | "unknown" | "conflicting";
export type GeometryRow = { num: number; status: GeometryStatus; mappedYds: number | null; cardYds: number | null; detail: string };

export function geometryIntegrity(card: CardHole[], holes: MapHole[], verifiedNums?: number[]): GeometryRow[] {
  const byRef = new Map<number, MapHole>();
  for (const h of holes || []) if (Number.isFinite(Number(h?.ref))) byRef.set(Number(h.ref), h);
  const verified = new Set(verifiedNums || []);
  return (card || []).map((c) => {
    const h = byRef.get(c.num);
    const mapped = h && Number(h.teeToGreenYds) > 0 ? Math.round(Number(h.teeToGreenYds)) : null;
    const cardYds = Number(c.yards) > 0 ? Number(c.yards) : null;
    if (mapped == null) return { num: c.num, status: "unknown" as GeometryStatus, mappedYds: null, cardYds, detail: "No map geometry yet" };
    if (cardYds == null) return { num: c.num, status: "unknown" as GeometryStatus, mappedYds: mapped, cardYds: null, detail: "No card yardage to compare" };
    // Doglegs make the straight tee->green line SHORTER than the carded yardage, so tolerate the map being
    // up to 25% short; flag only a material disagreement (also guard tiny absolute gaps on short holes).
    const lo = cardYds * 0.6, hi = cardYds * 1.12;
    const gap = Math.abs(mapped - cardYds);
    const consistent = (mapped >= lo && mapped <= hi) || gap <= 25;
    if (!consistent) return { num: c.num, status: "conflicting" as GeometryStatus, mappedYds: mapped, cardYds, detail: `Map ~${mapped} yds vs card ${cardYds} yds` };
    return { num: c.num, status: (verified.has(c.num) ? "verified" : "consistent") as GeometryStatus, mappedYds: mapped, cardYds, detail: verified.has(c.num) ? "Verified map" : "Map matches card" };
  });
}

// Stroke-index distribution check (card-only). A valid 18-hole card uses each SI 1..18 exactly once (1..9
// for nine holes). Flags duplicates and out-of-range values so a mis-entered SI is caught. Does not infer
// the "correct" SI — only reports what's wrong.
export function siDistributionIssues(card: CardHole[]): string[] {
  const out: string[] = [];
  const n = (card || []).length;
  if (n !== 9 && n !== 18) return out; // only standard cards have a canonical SI set
  // A nine-hole round carved from an 18-hole course KEEPS the original 1..18 stroke indexes (a front nine
  // might be SI 7,3,15,1,…). Detect that (any SI > 9 on a 9-hole card) and validate it as a 9-of-18 layout:
  // check only integer validity + duplicates, NOT the canonical 1..9 set — otherwise every such round would
  // false-flag. A standalone 9-hole course uses 1..9 and is validated fully.
  const maxValid = n === 18 ? 18 : (card.some((c) => (Number(c.si) || 0) > 9) ? 18 : 9);
  const canonical = !(n === 9 && maxValid === 18); // only expect a full 1..n set for true 9- or 18-hole cards
  const seen = new Map<number, number[]>();
  let anyInvalid = false;
  for (const c of card) {
    const raw = Number(c.si);
    if (!Number.isInteger(raw) || raw < 1 || raw > maxValid) { anyInvalid = true; out.push(`Hole ${c.num} has an invalid stroke index (${c.si ?? "—"})`); continue; }
    const arr = seen.get(raw) || []; arr.push(c.num); seen.set(raw, arr);
  }
  for (const [si, nums] of seen) if (nums.length > 1) out.push(`SI ${si} is used on holes ${nums.join(", ")} — each stroke index should appear once`);
  if (canonical) {
    const missing: number[] = [];
    for (let i = 1; i <= n; i++) if (!seen.has(i)) missing.push(i);
    if (missing.length && (out.length || anyInvalid)) out.push(`Missing stroke index: ${missing.join(", ")}`);
  }
  return out;
}

// ---- WS-T5 — play-order navigation for groups that do not start on the first hole (shotgun / two-tee) ----
// A group that tees off on hole 14 plays 14..18, then 1..13: "next" after the last card hole wraps to the first,
// and the round ends on the hole BEFORE the starting hole. Indices are card positions (0-based).
export function playStep(idx: number, count: number, startIdx: number, dir: 1 | -1): number {
  if (count <= 0) return 0;
  const s = ((startIdx % count) + count) % count;
  const last = (s - 1 + count) % count;
  if (dir === 1 && idx === last) return idx;
  if (dir === -1 && idx === s) return idx;
  return (idx + dir + count) % count;
}
// 1-based position of a card index in the golfer's play order (for the progress bar).
export function playPos(idx: number, count: number, startIdx: number): number {
  if (count <= 0) return 0;
  const s = ((startIdx % count) + count) % count;
  return ((idx - s + count) % count) + 1;
}
