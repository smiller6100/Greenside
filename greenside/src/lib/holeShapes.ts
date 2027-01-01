// Which mapped shapes of a hole can be trusted. PURE: one rule for the map builder, every map the server hands out, the copy a phone keeps, and the
// Mapping Center. All points are [lat, lng].
//
// A shape is held back only for something no real golf hole can have, never for its size: a large lake, a river or the sea beside a hole is a hazard.
//   open     its outline never closes. A river mapped bank by bank is many open pieces; one of them closed with a straight line is a lake that is not there.
//   covers   water or sand that takes in the tee, the green and the way between them. (A green inside a lake is an island green: that stays.)
//   crossed  its outline crosses itself so that a real part of it lies on the wrong side.
// Nothing stored is changed: a shape in doubt is not drawn and not used for advice, and it goes to a person. The same shape mapped twice is shown once.
type P = number[];
export type ShapeKind = "water" | "bunker" | "fairway" | "rough" | "tee" | "green";
export type ShapeDoubt = { kind: ShapeKind; code: "open" | "covers" | "crossed"; detail: string };
const M = 111320, okP = (p: any): p is P => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]), same = (a: P, b: P) => Math.abs(a[0] - b[0]) < 1e-7 && Math.abs(a[1] - b[1]) < 1e-7;
const flat = (o: P) => { const k = Math.cos((o[0] * Math.PI) / 180) * M; return (p: P): [number, number] => [(p[1] - o[1]) * k, (p[0] - o[0]) * M]; };
const signed = (q: [number, number][]) => { let a = 0; for (let i = 0, j = q.length - 1; i < q.length; j = i++) a += q[j][0] * q[i][1] - q[i][0] * q[j][1]; return a / 2; };
export const ringArea = (r: P[]): number => (r.length < 3 ? 0 : Math.abs(signed(r.map(flat(r[0])))));
export const inRing = (p: P, r: P[]): boolean => { let on = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][0] > p[0] !== r[j][0] > p[0] && p[1] < ((r[j][1] - r[i][1]) * (p[0] - r[i][0])) / (r[j][0] - r[i][0]) + r[i][1]) on = !on; return on; };
/** In the shape and not on one of its islands. */
export const inShape = (p: P, r: P[], islands?: P[][] | null): boolean => inRing(p, r) && !(islands || []).some((x) => inRing(p, x));
/** The gap in metres when an outline does not close, else 0. A shape drawn by hand often leaves out the last side: that gap is like its other sides. */
export function openGap(r: P[]): number {
  if (r.length < 3 || same(r[0], r[r.length - 1])) return 0; const q = r.map(flat(r[0])), d = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]); let side = 0; for (let i = 1; i < q.length; i++) side = Math.max(side, d(q[i - 1], q[i]));
  const gap = d(q[0], q[q.length - 1]); return gap > 40 && gap > side * 3 ? Math.round(gap) : 0;
}
/** How much of a shape (0 to 0.5) lies on the wrong side of a crossing in its own outline. */
export function crossedPart(r: P[]): number {
  const q = (r.length > 3 && same(r[0], r[r.length - 1]) ? r.slice(0, -1) : r).map(flat(r[0])), n = q.length; if (n < 4 || n > 400) return 0; let worst = 0;
  const o = (a: P, b: P, c: P) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) { if (!i && j === n - 1) continue; const a = q[i], b = q[i + 1], c = q[j], d = q[(j + 1) % n];
    if (Math.max(a[0], b[0]) < Math.min(c[0], d[0]) || Math.max(c[0], d[0]) < Math.min(a[0], b[0]) || o(a, b, c) * o(a, b, d) >= 0 || o(c, d, a) * o(c, d, b) >= 0) continue;
    const u = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]), t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / u, at: [number, number] = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
    const x = Math.abs(signed([at, ...q.slice(i + 1, j + 1)])), y = Math.abs(signed([at, ...q.slice(j + 1), ...q.slice(0, i + 1)])); if (x + y > 0) worst = Math.max(worst, Math.min(x, y) / (x + y)); }
  return worst;
}
const say = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`), NAME: Record<ShapeKind, string> = { water: "Water", bunker: "Bunker", fairway: "Fairway", rough: "Rough", tee: "Tee box", green: "Green" };
/** The points of a hole from tee to green, close together. */
function way(h: any): P[] { const l: P[] = (Array.isArray(h?.line) ? h.line : []).filter(okP), pts = l.length > 1 ? l : [h?.tee, h?.greenC].filter(okP), out: P[] = []; for (let i = 1; i < pts.length; i++) for (let k = 0; k <= 10; k++) out.push([pts[i - 1][0] + ((pts[i][0] - pts[i - 1][0]) * k) / 10, pts[i - 1][1] + ((pts[i][1] - pts[i - 1][1]) * k) / 10]); return out; }
export function doubtOf(kind: ShapeKind, poly: any, islands: P[][] | null | undefined, h: any): ShapeDoubt | null {
  const r: P[] = (Array.isArray(poly) ? poly : []).filter(okP); if (r.length < 3) return null; // too little to draw: never drawn
  const gap = openGap(r); if (gap) return { kind, code: "open", detail: `${NAME[kind]}: the outline does not close (a gap of ${say(gap)})` };
  if (kind === "water" || kind === "bunker") { const w = way(h), a = w[0], b = okP(h?.greenC) ? h.greenC : w[w.length - 1]; if (w.length && Math.hypot(...flat(w[0])(w[w.length - 1])) > 40 && inShape(okP(h?.tee) ? h.tee : a, r, islands) && inShape(b, r, islands) && w.filter((p) => inShape(p, r, islands)).length >= w.length * 0.9) return { kind, code: "covers", detail: `${NAME[kind]} covers the whole hole, tee to green` }; }
  if (crossedPart(r) > 0.15) return { kind, code: "crossed", detail: `${NAME[kind]}: the outline crosses itself` };
  return null;
}
/** Two outlines of the same thing: as large as each other, and all four sides in the same place. */
const twin = (a: P[], b: P[]) => { const x = ringArea(a), y = ringArea(b); if (!x || !y || Math.min(x, y) < Math.max(x, y) * 0.8) return false; const f = flat(a[0]), sides = (r: P[]) => { const q = r.map(f), e = q.map((p) => p[0]), n = q.map((p) => p[1]); return [Math.min(...e), Math.max(...e), Math.min(...n), Math.max(...n)]; }, p = sides(a), q = sides(b), room = Math.max(1.5, Math.min(p[1] - p[0], p[3] - p[2]) * 0.08); return p.every((v, i) => Math.abs(v - q[i]) <= room); };

/** The hole as it may be shown, and what was held back. The very same object when nothing is wrong, so a good hole cannot change. */
export function trustedHole<T = any>(h: T): { hole: T; doubts: ShapeDoubt[] } {
  const x: any = h; if (!x || typeof x !== "object") return { hole: h, doubts: [] }; const doubts: ShapeDoubt[] = []; let changed = false;
  const keep = <Z,>(list: any, kindOf: (z: Z) => ShapeKind | null, ring: (z: Z) => any, isl: (z: Z) => any): Z[] | undefined => { if (!Array.isArray(list)) return list; const seen: [ShapeKind, P[]][] = [];
    const out = list.filter((z: Z) => { const k = z && kindOf(z), r = z && ring(z); if (!k || !Array.isArray(r)) return true; const d = doubtOf(k, r, isl(z), x); if (d) { doubts.push(d); return false; } const p = r.filter(okP); if (p.length >= 3 && seen.some(([q, s]) => q === k && twin(s, p))) return false; seen.push([k, p]); return true; }); if (out.length === list.length) return list; changed = true; return out; };
  const hazards = keep<any>(x.hazards, (z) => (z.kind === "water" || z.kind === "bunker" ? z.kind : null), (z) => z.poly, (z) => z.holes), of = (l: any, k: ShapeKind) => keep<any>(l, () => k, (z) => z, () => null), fairways = of(x.fairways, "fairway"), rough = of(x.rough, "rough"), tees = of(x.tees, "tee");
  let green = x.green; if (Array.isArray(green) && green.length) { const d = doubtOf("green", green, null, x); if (d) { doubts.push(d); green = null; changed = true; } }
  if (!changed) return { hole: h, doubts }; return { hole: { ...x, hazards, fairways, rough, tees, green }, doubts };
}
const key = (d: any) => `${d?.kind}|${d?.code}|${d?.detail}`, clean = (l: any): ShapeDoubt[] => (Array.isArray(l) ? l : []).filter((d: any) => d && NAME[d.kind as ShapeKind] && typeof d.detail === "string");
/** Everything in doubt on a hole: what the builder already held back (`withheld`) and what its shapes show now. */
export function holeDoubts(h: any): ShapeDoubt[] { const out = clean(h?.withheld); for (const d of trustedHole(h).doubts) if (!out.some((x) => key(x) === key(d))) out.push(d); return out; }
/** A served map, in place: what is in doubt leaves the drawing and the advice, and is named in `withheld`. */
export function withholdShapes(map: any): number {
  if (!map || !Array.isArray(map.holes)) return 0; let n = 0;
  map.holes = map.holes.map((h: any) => { if (!h || typeof h !== "object") return h; const all = holeDoubts(h); if (!all.length && !h.withheld) { return trustedHole(h).hole; } n += all.length; return { ...trustedHole(h).hole, withheld: all }; }); return n;
}

/** Which rules built a map (`map.shapes`): 2 = lakes and rivers joined up, their islands kept, and linked to a hole by their shore. */
export const SHAPES = 2;
// ---- building: a mapped feature as whole shapes -------------------------------------------------------------------------------------------------
export type Whole = { poly: P[]; holes?: P[][]; /** the outline never closes: `poly` is the piece there is, for finding the holes it lies on */ open?: boolean;
  /** the map service left some of it out: unfinished, not wrong */ part?: boolean; /** pieces of an island that never close */ loose?: P[][] };
/** A ring as OpenStreetMap means it: it ends in the very point it began with. (`openGap` is for stored shapes: one drawn by hand may leave out the last side.) */
export const closedRing = (r: P[]): boolean => r.length >= 4 && same(r[0], r[r.length - 1]);
/** Metres between the two ends of an outline. */
export const endsApart = (r: P[]): number => (r.length < 2 ? 0 : Math.round(Math.hypot(...flat(r[0])(r[r.length - 1]))));
/** Far shores of a lake are not this hole's: the part within `m` metres of the hole, or the shape itself when it is not larger than that. null = none of it. */
export function nearPart(poly: P[], holes: P[][] | undefined, around: P[], m = 600): { poly: P[]; holes?: P[][] } | null {
  const f = flat(around[0]), k = Math.cos((around[0][0] * Math.PI) / 180) * M, g = around.map(f), box = [Math.min(...g.map((p) => p[0])) - m, Math.min(...g.map((p) => p[1])) - m, Math.max(...g.map((p) => p[0])) + m, Math.max(...g.map((p) => p[1])) + m];
  const cut = (r: P[]): P[] | null => { let q = r.map(f) as P[]; if (q.every((p) => p[0] >= box[0] && p[0] <= box[2] && p[1] >= box[1] && p[1] <= box[3])) return r; if (same(r[0], r[r.length - 1])) q = q.slice(0, -1);
    for (const [ax, lim, sg] of [[0, box[0], 1], [1, box[1], 1], [0, box[2], -1], [1, box[3], -1]] as const) { const out: P[] = [], on = (p: P) => (p[ax] - lim) * sg >= 0; q.forEach((p, i) => { const a = q[(i + q.length - 1) % q.length]; if (on(a) !== on(p)) { const t = (lim - a[ax]) / (p[ax] - a[ax]); out.push([a[0] + (p[0] - a[0]) * t, a[1] + (p[1] - a[1]) * t]); } if (on(p)) out.push(p); }); q = out; if (q.length < 3) return null; }
    const out = q.map((p) => [Number((around[0][0] + p[1] / M).toFixed(7)), Number((around[0][1] + p[0] / k).toFixed(7))]); return [...out, out[0]]; };
  // Fewer points first, then the cut: the edge of the cut must stay straight. 380: what one drawn shape may have (the map editor takes 400).
  const fit = (r: P[]) => { let c = cut(r); for (let tol = 0.5; c && c.length > 380 && tol < 40; tol *= 1.6) c = cut(fewer(r, tol)); return c; };
  const p = fit(poly); if (!p) return null; const inn = (holes || []).map(fit).filter((x): x is P[] => !!x).slice(0, 40); return { poly: p, ...(inn.length ? { holes: inn } : {}) };
}
const lean = new WeakMap<P[], Map<number, P[]>>(); // one lake lies on many holes: worked out once
/** The outline without the points that change it by less than `tol` metres. */
export function fewer(r: P[], tol: number): P[] {
  const had = lean.get(r)?.get(tol); if (had) return had; const q = r.map(flat(r[0])), half = r.length >> 1, on = new Set<number>([0, half, r.length - 1]), st: [number, number][] = [[0, half], [half, r.length - 1]];
  while (st.length) { const [a, b] = st.pop()!; let w = tol, at = -1; const [ax, ay] = q[a], dx = q[b][0] - ax, dy = q[b][1] - ay, L = dx * dx + dy * dy; for (let i = a + 1; i < b; i++) { const t = L ? Math.max(0, Math.min(1, ((q[i][0] - ax) * dx + (q[i][1] - ay) * dy) / L)) : 0, d = Math.hypot(q[i][0] - ax - t * dx, q[i][1] - ay - t * dy); if (d > w) { w = d; at = i; } } if (at > 0) { on.add(at); st.push([a, at], [at, b]); } }
  const out = r.filter((_, i) => on.has(i)); if (!lean.has(r)) lean.set(r, new Map()); lean.get(r)!.set(tol, out); return out;
}
/** The points of a shape that count for the frame a hole is shown in: all of a pond, of a lake only what lies near the hole. */
export function framePts(poly: P[], line: P[], m = 250): P[] { const l = (line || []).filter(okP), r = (poly || []).filter(okP); if (!l.length) return r; const f = flat(l[0]), g = l.map(f); return r.filter((p) => { const q = f(p); return g.some((a) => Math.hypot(a[0] - q[0], a[1] - q[1]) < m); }); }
/** Metres from a hole's line to a shape: 0 when the line runs through it, however narrow the shape is there. Exact: two stretches that do not cross are
 *  nearest to each other at an end of one of them. `closed` false: `poly` is a piece of shore, with nothing inside. */
export function toLine(poly: P[], holes: P[][] | undefined, line: P[], closed = true): number {
  if (line.length < 2) return Infinity; const f = flat(line[0]), l = line.map(f); let best = Infinity;
  if (closed && line.some((p) => inShape(p, poly, holes))) return 0;
  const side = (a: P, b: P, p: P) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]), cross = (a: P, b: P, c: P, d: P) => side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
  const seg = (p: P, a: P, b: P) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0; return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
  for (const r of [poly, ...(holes || [])]) { const q = r.map(f); for (let i = closed ? 0 : 1; i < q.length; i++) { const a = q[(i + q.length - 1) % q.length], b = q[i]; for (let j = 1; j < l.length; j++) if (cross(l[j - 1], l[j], a, b)) return 0; else best = Math.min(best, seg(b, l[j - 1], l[j]), seg(l[j - 1], a, b), seg(l[j], a, b)); } }
  return best;
}
