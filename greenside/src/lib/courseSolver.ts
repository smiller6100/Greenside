// Which green and which tee belong to which hole of the scorecard, for the whole course at once. For courses where the map has greens and tees (or
// some of the holes) but does not say which hole is which. Pure; the same module serves the offline engine (tools/courses/solve.ts) and the
// administrator's map workspace. What it returns is a PROPOSAL: a person accepts it. Nothing here publishes, and no course is named here.
//
// How it decides. A hole is a pair (tee, green). For hole i of the card a pair costs little when its playing length is the printed one, for any of the
// tees the card prints, and when the way from tee to green lies on fairway (straight, or with one bend or two). Two holes in a row cost little when
// the walk from one green to the next tee is short. A green is used once. The cheapest whole round is searched (a beam over the holes in order, one
// best state kept for every set of used greens and last green), so one hole that would fit two places is settled by all the others.
// A hole line the map already has is an anchor: its pair is preferred, its number is believed unless the rest of the course says otherwise.
//
// How sure. Every hole is solved again with its answer forbidden. The price of the best other round is the hole's margin: small means that another
// layout explains the card about as well. Below MARGIN_SURE the hole is a question for a person, with that other answer beside it.
import { geoYards, type LL } from "./holeAssoc.ts";

export type SolveShape = { id: string; c: LL; ring?: LL[] };
export type SolveHole = { num: number; par?: number | null; /** printed yards, one per tee, any order */ yards: number[]; /** the number it has on the ground, where that is another: hole 12 of three nines in a row is that nine's 3 */ ref?: number };
export type SolveLine = { id: string; ref: number | null; line: LL[] };
export type SolveInput = { greens: SolveShape[]; tees: SolveShape[]; fairways?: LL[][]; lines?: SolveLine[]; /** the clubhouse, when the map has it: nines start and end near it */ house?: LL | null; card: SolveHole[];
  /** the hole where a new nine starts (a walk by the clubhouse, not a short one): 10 unless said; several for a club of three or four nines */ turn?: number | number[] };
export type SolvedHole = { num: number; ref?: number; green: string | null; tee: string | null; line: LL[]; /** yards along the proposed line, from that tee */ yards: number | null; printed: number | null;
  walk: number | null; margin: number; /** the same lead asked apart: that this is its tee, its way there, and its number (its green played as another hole) */ lead: { tee: number; route: number; number: number }; sure: boolean; anchor: "agrees" | "differs" | null; why: string[]; other: { green: string | null; tee: string | null; line: LL[]; yards: number | null } | null };
export type Solved = { ok: boolean; reason?: string; cost: number; /** mean cost of a hole: how well this card fits this ground at all */ fit: number; holes: SolvedHole[]; sure: number; unusedGreens: string[]; /** every whole round the search found, the cheapest first: what is left of them once a person has settled a hole (`settle`) */ rounds: Round[] };
export type Round = { cost: number; greens: (string | null)[] };

type P = [number, number];
type Way = { len: number; off: number; via: P | null; /** a second bend */ via2?: P };
type Cand = { id?: number; pts?: P[]; t: number; g: number; cost: number; way: Way; yd: number; anchor: number /* index of a line, -1 none */; missing?: boolean };

/** Set on courses OpenStreetMap has whole, outside Wisconsin, and measured with tools/courses/solve.ts; the same for every course. */
export const SOLVE = { SIG0: 6.3, SIGP: 0.026, WALK: [[15, 1.6], [30, 0.5], [60, 0], [100, 0.3], [150, 1.1], [200, 2], [300, 3.4], [450, 5], [700, 7], [1200, 9]] as [number, number][], WALK_TURN: 0.33,
  OFF: 0.045, /** what a way off the fairway costs at most: a fairway nobody drew must not lead the whole round astray */ OFF_MOST: 5, BEND: 0.9, OVER: 3, REF: 5, LINE: 3, MISS: 11, TEE_TWICE: 3, HOUSE: 1.2, CROSS: 2.5, SIDE: 1.5, BEAM: 6000, BEAM_OTHER: 1500, CANDS: 250, /** pairs kept for one green */ PER_GREEN: 20, CAP: 30 };
const SHY = [0.6, 1.5, 4];
/** From this lead over the next best round a hole is called sure, where the round as a whole fits (its cost for each hole at most FIT_SURE). */
export const MARGIN_SURE = 6, FIT_SURE = 2.6, FIT_MAX = 6, FAIRWAY_DOUBT = 2.4, FAIRWAY_RATIO = 2.2;

const interp = (tab: [number, number][], x: number) => { if (x <= tab[0][0]) return tab[0][1]; for (let i = 1; i < tab.length; i++) if (x <= tab[i][0]) { const [a, b] = tab[i - 1], [c, d] = tab[i]; return b + ((x - a) / (c - a)) * (d - b); } return tab[tab.length - 1][1] + (x - tab[tab.length - 1][0]) / 400; };
const inside = (p: P, r: P[]) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > p[1]) !== (r[j][1] > p[1]) && p[0] < ((r[j][0] - r[i][0]) * (p[1] - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
const dist = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** The ground of one course in yards, with every way from every tee to every green. Made once; solving again (another card, a fixed hole) reuses it. */
export function prepareGround(given: Pick<SolveInput, "greens" | "tees" | "fairways" | "lines">) {
  // Two lines can end nearest to one green, where the other's is not drawn: the green is the nearer line's, and a line without a green of its own ends at its own last point.
  const ends = (given.lines || []).map((l, i) => { const e = l.line[l.line.length - 1]; let g = -1, d = 45; given.greens.forEach((q, k) => { const w = geoYards(q.c, e); if (w < d) { d = w; g = k; } }); return { i, g, d, e, id: l.id }; });
  for (const a of ends) if (a.g >= 0 && ends.some((b) => b !== a && b.g === a.g && (b.d < a.d || (b.d === a.d && b.i < a.i)))) a.g = -2;
  const own = ends.filter((a) => a.g < 0), x = { ...given, greens: [...given.greens, ...own.map((a) => ({ id: `end:${a.id}`, c: a.e }))] }; own.forEach((a, k) => { a.g = given.greens.length + k; });
  const all = [...x.greens.map((g) => g.c), ...x.tees.map((t) => t.c)], o: LL = all.length ? [all.reduce((s, p) => s + p[0], 0) / all.length, all.reduce((s, p) => s + p[1], 0) / all.length] : [0, 0];
  const ky = geoYards([o[0] - 0.005, o[1]], [o[0] + 0.005, o[1]]) / 0.01, kx = geoYards([o[0], o[1] - 0.005], [o[0], o[1] + 0.005]) / 0.01;
  const xy = (p: LL): P => [(p[1] - o[1]) * kx, (p[0] - o[0]) * ky], ll = (p: P): LL => [o[0] + p[1] / ky, o[1] + p[0] / kx];
  const G = x.greens.map((g) => xy(g.c)), T = x.tees.map((t) => xy(t.c)), F = (x.fairways || []).map((r) => r.map(xy)).filter((r) => r.length > 2);
  // fairway as a grid of 6 yards, and points along the fairways where a hole can bend
  const CELL = 6, xs = F.flat().map((p) => p[0]), ys = F.flat().map((p) => p[1]), x0 = Math.min(...xs, 0), y0 = Math.min(...ys, 0), W = F.length ? Math.ceil((Math.max(...xs) - x0) / CELL) + 1 : 0, H = F.length ? Math.ceil((Math.max(...ys) - y0) / CELL) + 1 : 0, on = new Uint8Array(W * H || 1);
  const bends: P[] = [];
  for (const r of F) { const bx = r.map((p) => p[0]), by = r.map((p) => p[1]), ax = Math.min(...bx), zx = Math.max(...bx), ay = Math.min(...by), zy = Math.max(...by);
    for (let j = Math.floor((ay - y0) / CELL); j <= (zy - y0) / CELL; j++) for (let i = Math.floor((ax - x0) / CELL); i <= (zx - x0) / CELL; i++) if (i >= 0 && j >= 0 && inside([x0 + (i + 0.5) * CELL, y0 + (j + 0.5) * CELL], r)) { on[j * W + i] = 1; if (i % 5 === 0 && j % 5 === 0) bends.push([x0 + (i + 0.5) * CELL, y0 + (j + 0.5) * CELL]); } }
  const fair = (p: P) => { const i = Math.floor((p[0] - x0) / CELL), j = Math.floor((p[1] - y0) / CELL); return i >= 0 && j >= 0 && i < W && j < H && on[j * W + i] === 1; };
  /** yards of a leg that are not on fairway, between `from` and `to` yards of it */
  const rough = (a: P, b: P, from: number, to: number) => { const d = dist(a, b); let n = 0; for (let s = Math.max(0, from); s < Math.min(d, to); s += 10) if (!fair([a[0] + ((b[0] - a[0]) * s) / d, a[1] + ((b[1] - a[1]) * s) / d])) n += 10; return n; };
  const crossed = (a: P, b: P, g: number) => { let n = 0; for (let k = 0; k < G.length; k++) { if (k === g) continue; const d = dist(a, b), u = ((G[k][0] - a[0]) * (b[0] - a[0]) + (G[k][1] - a[1]) * (b[1] - a[1])) / (d * d || 1); if (u > 0.08 && u < 0.95 && Math.abs((G[k][0] - a[0]) * (b[1] - a[1]) - (G[k][1] - a[1]) * (b[0] - a[0])) / (d || 1) < 13) n++; } return n; };
  const ways: Way[][] = [], over: number[] = []; // [t * greens + g]
  for (let t = 0; t < T.length; t++) for (let g = 0; g < G.length; g++) {
    const d = dist(T[t], G[g]), w: Way[] = []; over.push(0);
    if (d > 45 && d < 720) {
      over[over.length - 1] = crossed(T[t], G[g], g);
      w.push({ len: d, off: F.length && d > 270 ? rough(T[t], G[g], 170, d - 45) : 0, via: null });
      if (d > 200 && F.length) { // one bend, on a fairway, 130 yards or more from the tee; the best few of different lengths
        const best = new Map<number, Way>();
        for (const p of bends) { const a = dist(T[t], p); if (a < 130 || a > 420) continue; const b = dist(p, G[g]); if (b < 40 || b > 460 || a + b > d * 1.45) continue; const len = a + b; if (len < d + 4) continue;
          const off = rough(T[t], p, 170, a) + rough(p, G[g], 0, b - 45), k = Math.round(len / 12), had = best.get(k); if (!had || off < had.off) best.set(k, { len, off, via: p }); }
        const one = [...best.values()].filter((v) => v.off < Math.max(60, w[0].off));
        if (d > 330) { // two bends, only where the straight way leaves the fairway: the first where a drive ends, the second before the green
          const two = new Map<number, Way>(), A = bends.filter((p) => { const a = dist(T[t], p); return a >= 150 && a <= 300 && a + dist(p, G[g]) <= d * 1.35 && rough(T[t], p, 170, a) <= 20; }), B = bends.filter((p) => { const b = dist(p, G[g]); return b >= 60 && b <= 260; });
          for (const p of A) { const a = dist(T[t], p), oa = rough(T[t], p, 170, a); for (const q of B) { const m = dist(p, q), b = dist(q, G[g]), len = a + m + b; if (m < 80 || m > 320 || len > d * 1.35) continue; const k = Math.round(len / 12); if ((best.get(k)?.off ?? 1e9) < 15) continue;
            const off = oa + rough(p, q, 0, m) + rough(q, G[g], 0, b - 45), had = two.get(k); if (!had || off < had.off) two.set(k, { len, off, via: p, via2: q }); } }
          one.push(...[...two.values()].filter((v) => v.off < 40 && v.off < w[0].off - 40)); }
        w.push(...one);
      }
    }
    ways.push(w);
  }
  // the lines the map has: which tee and which green each one joins
  const near = (p: P, L: P[], max: number) => { let k = -1, m = max; L.forEach((q, i) => { const d = dist(p, q); if (d < m) { m = d; k = i; } }); return k; };
  const L = (x.lines || []).map((l, li) => { const q = l.line.map(xy); let len = 0; for (let i = 1; i < q.length; i++) len += dist(q[i - 1], q[i]); const g = ends[li].g; return { ref: l.ref, g, t: near(q[0], T, 60), len, q }; });
  return { xy, ll, G, T, ways, over, L, x };
}
export type Ground = ReturnType<typeof prepareGround>;

const wayCost = (w: Way, y: number, par: number | null | undefined) => { const z = (w.len - y) / (SOLVE.SIG0 + SOLVE.SIGP * y); return z * z * 0.5 + (y > 250 ? Math.min(SOLVE.OFF_MOST, w.off * SOLVE.OFF) : 0) + (w.via ? SOLVE.BEND * (w.via2 ? 2 : 1) + (par === 3 ? 6 : 0) : 0); };

/** Every pair that could be this hole, cheapest first. */
function candidates(gd: Ground, h: SolveHole): Cand[] {
  const out: Cand[] = [], n = gd.G.length, ys = [...new Set(h.yards.filter((y) => y > 40))].sort((a, b) => b - a); if (!ys.length) return out;
  const near = (g: number) => gd.L.findIndex((l) => l.g === g);
  for (let g = 0; g < n; g++) {
    // each tee box for itself: which printed tee it could be; then how many of the other printed tees have a box on the same way
    const at: { t: number; cost: number; way: Way; yd: number }[] = [];
    for (let t = 0; t < gd.T.length; t++) { let b: any = null; for (const w of gd.ways[t * n + g]) for (const y of ys) { const c = wayCost(w, y, h.par); if (!b || c < b.cost) b = { t, cost: c, way: w, yd: y }; } if (b && b.cost < SOLVE.CAP) at.push(b); }
    const li = near(g), line = li >= 0 ? gd.L[li] : null;
    for (const a of at) {
      let miss = 0; for (const y of ys) { let m = 1; for (const b of at) { const dx = gd.T[a.t], ex = gd.T[b.t]; if (dist(dx, ex) > 160) continue; const u = Math.abs(ang(gd.G[g], dx) - ang(gd.G[g], ex)), off = Math.min(u, 2 * Math.PI - u) * Math.min(dist(dx, gd.G[g]), 200); if (off > 45) continue; const r = Math.abs(b.way.len - y); m = Math.min(m, (r / 22) ** 2); } miss += m; }
      let cost = a.cost + (miss / ys.length) * 2.2 + gd.over[a.t * n + g] * SOLVE.OVER, anchor = -1;
      if (line) { const same = line.t < 0 || dist(gd.T[line.t], gd.T[a.t]) < 130; if (same) { anchor = li; cost -= SOLVE.LINE; } else cost += SOLVE.LINE; if (line.ref != null) cost += line.ref === (h.ref ?? h.num) ? -SOLVE.REF : same ? SOLVE.REF : 0; }
      out.push({ t: a.t, g, cost, way: a.way, yd: a.yd, anchor });
    }
    // a line whose tee is not drawn: the line's own start is the tee
    if (line && line.t < 0) { let b: any = null; for (const y of ys) { const c = wayCost({ len: line.len, off: 0, via: null }, y, h.par); if (!b || c < b.c) b = { c, y }; } if (b.c < SOLVE.CAP) out.push({ t: -1 - li, g, cost: b.c + 1 - SOLVE.LINE + (line.ref == null ? 0 : line.ref === (h.ref ?? h.num) ? -SOLVE.REF : SOLVE.REF), way: { len: line.len, off: 0, via: null }, yd: b.y, anchor: li }); }
  }
  const per = new Map<number, number>(); out.sort((a, b) => a.cost - b.cost);
  return out.filter((c) => { const k = per.get(c.g) || 0; per.set(c.g, k + 1); return k < SOLVE.PER_GREEN; }).slice(0, SOLVE.CANDS);
}
/** The first tee, the turn and the last green lie near the clubhouse, on most courses: a far one costs a little, never more. */
function byHouse(gd: Ground, list: Cand[], house: LL | null | undefined, i: number, N: number, turn: Set<number>): Cand[] {
  const tee = i === 0 || (N > 9 && turn.has(i + 1)), green = i === N - 1 || (N > 9 && turn.has(i + 2)); if (!house || (!tee && !green)) return list; const h = gd.xy(house), far = (p: P) => Math.min(2, Math.max(0, dist(p, h) - 180) / 160) * SOLVE.HOUSE;
  return list.map((c) => ({ ...c, cost: c.cost + (tee ? far(teeAt(gd, c.t)) : 0) + (green ? far(gd.G[c.g]) : 0) })).sort((a, b) => a.cost - b.cost);
}
const ang = (a: P, b: P) => Math.atan2(b[1] - a[1], b[0] - a[0]);
const bendsOf = (w: Way): P[] => (w.via ? (w.via2 ? [w.via, w.via2] : [w.via]) : []);
const teeAt = (gd: Ground, t: number): P => (t >= 0 ? gd.T[t] : gd.L[-1 - t].q[0]);

const cut = (a: P, b: P, c: P, d: P) => { const o = (p: P, q: P, r: P) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0; };
const toSeg = (p: P, a: P, b: P) => { const x = b[0] - a[0], y = b[1] - a[1], u = Math.max(0, Math.min(1, ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / (x * x + y * y || 1))); return dist(p, [a[0] + u * x, a[1] + u * y]); };
/** What it costs that two holes of one round lie like this: holes seldom cross, and never share a corridor. Remembered for every pair of candidates. */
function clashes(gd: Ground, cands: Cand[][]) {
  const all = cands.flat(), n = all.length, M = new Uint8Array(n * n); all.forEach((c, i) => { c.id = i; const a = teeAt(gd, c.t), z = gd.G[c.g]; c.pts = c.anchor >= 0 ? [a, ...gd.L[c.anchor].q.slice(1, -1), z] : [a, ...bendsOf(c.way), z]; });
  const half = (q: P[]) => { let L = 0; for (let i = 1; i < q.length; i++) L += dist(q[i - 1], q[i]); let h = L / 2; for (let i = 1; i < q.length; i++) { const d = dist(q[i - 1], q[i]); if (h <= d) return [q[i - 1][0] + ((q[i][0] - q[i - 1][0]) * h) / (d || 1), q[i - 1][1] + ((q[i][1] - q[i - 1][1]) * h) / (d || 1)] as P; h -= d; } return q[q.length - 1]; };
  return (x: Cand, y: Cand) => { const k = x.id! * n + y.id!; if (M[k]) return M[k] - 1; let c = 0; const p = x.pts!, q = y.pts!; for (let i = 1; i < p.length; i++) for (let j = 1; j < q.length; j++) if (cut(p[i - 1], p[i], q[j - 1], q[j])) c |= 1;
    const m = half(p), h = half(q); let dm = 1e9, dh = 1e9; for (let j = 1; j < q.length; j++) dm = Math.min(dm, toSeg(m, q[j - 1], q[j])); for (let i = 1; i < p.length; i++) dh = Math.min(dh, toSeg(h, p[i - 1], p[i])); if (Math.min(dm, dh) < 22) c |= 2; M[k] = M[y.id! * n + x.id!] = c + 1; return c; };
}
type Clash = ReturnType<typeof clashes>;

/** The states of one step of the search, side by side. Used greens are three words of bits (96 greens). */
type Step = { n: number; c: Float64Array; a: Int32Array; b: Int32Array; d: Int32Array; g: Int16Array; from: Int32Array; cand: Int16Array; first: Int32Array };
const step = (n: number): Step => ({ n, c: new Float64Array(n), a: new Int32Array(n), b: new Int32Array(n), d: new Int32Array(n), g: new Int16Array(n), from: new Int32Array(n), cand: new Int16Array(n), first: new Int32Array(n) });
const NONE = -9999;
/** The cheapest whole round. `ban`: hole index -> a green it may not have. `fix`: hole index -> the only green it may have. */
function round(gd: Ground, cands: Cand[][], clash: Clash, turn: Set<number>, width: number, ban?: Map<number, number>, fix?: Map<number, number>, shy?: { list: (Cand | null)[]; by: number }): { c: number; list: (Cand | null)[] } | null {
  const N = cands.length, nT = gd.T.length + gd.L.length, W = new Float32Array(gd.G.length * nT).fill(-1), steps: Step[] = [], lists: Cand[][] = [];
  const walk = (g: number, t: number) => { const k = g * nT + t + gd.L.length; let v = W[k]; if (v < 0) W[k] = v = interp(SOLVE.WALK, dist(gd.G[g], teeAt(gd, t))); return v; };
  let s = step(1); s.g[0] = -1; s.first[0] = NONE; s.cand[0] = -1;
  for (let i = 0; i < N; i++) {
    const b = ban?.get(i), f = fix?.get(i), list = cands[i].filter((c) => (b == null || c.g !== b) && (f == null || c.g === f)).map((c) => (shy && shy.list[i]?.g === c.g ? { ...c, cost: c.cost + shy.by } : c)), M = list.length, soft = turn.has(i + 1) ? SOLVE.WALK_TURN : 1; lists.push(list);
    const cost: number[] = [], who: number[] = []; // who = state * (M + 1) + candidate; M = this hole is not on the map
    for (let k = 0; k < s.n; k++) { const base = s.c[k], g = s.g[k], ua = s.a[k], ub = s.b[k], ud = s.d[k], pt = i ? steps[i - 1] && s.cand[k] >= 0 ? lists[i - 1][s.cand[k]].t : NONE : NONE;
      for (let q = 0; q < M; q++) { const c = list[q], w = c.g; if (((w < 32 ? ua >>> w : w < 64 ? ub >>> (w - 32) : ud >>> (w - 64)) & 1) !== 0) continue; cost.push(base + c.cost + (g < 0 ? 0 : walk(g, c.t) * soft) + (pt === c.t ? SOLVE.TEE_TWICE : 0)); who.push(k * (M + 1) + q); }
      if (f == null) { cost.push(base + SOLVE.MISS); who.push(k * (M + 1) + M); } }
    if (!cost.length) return null;
    // the cheapest ones, one for every set of used greens and last green
    let idx: number[]; if (cost.length > width * 6) { const smp = []; for (let k = 0; k < 4000; k++) smp.push(cost[Math.floor((k * cost.length) / 4000)]); smp.sort((x, y) => x - y); const lim = smp[Math.min(3999, Math.ceil((4000 * width * 4) / cost.length))]; idx = []; for (let k = 0; k < cost.length; k++) if (cost[k] <= lim) idx.push(k); } else idx = cost.map((_, k) => k);
    for (const k of idx) { const q = who[k] % (M + 1); if (q === M) continue; const c = list[q]; let e = 0; for (let j = i - 1, st = Math.floor(who[k] / (M + 1)); j >= 0; j--) { const r = steps[j].cand[st]; if (r >= 0) { const v = clash(c, lists[j][r]); if (v) e += (v & 1 ? SOLVE.CROSS : 0) + (v & 2 ? SOLVE.SIDE : 0); } st = steps[j].from[st]; } cost[k] += e; }
    idx.sort((x, y) => cost[x] - cost[y]); const nx = step(Math.min(width, idx.length)), seen = new Set<number>(); let n = 0;
    for (const k of idx) { if (n >= width) break; const st = Math.floor(who[k] / (M + 1)), q = who[k] % (M + 1), c = q < M ? list[q] : null; let a = s.a[st], bb = s.b[st], d = s.d[st]; if (c) { if (c.g < 32) a |= 1 << c.g; else if (c.g < 64) bb |= 1 << (c.g - 32); else d |= 1 << (c.g - 64); }
      let h1 = Math.imul(a ^ (a >>> 15), 0x2c1b3c6d) ^ Math.imul(bb ^ (bb >>> 13), 0x297a2d39) ^ Math.imul(d + 77, 0x1b56c4e9), h2 = Math.imul(a ^ 0x5bd1e995, 0x85ebca6b) ^ Math.imul(bb + 13, 0xc2b2ae35) ^ Math.imul((c ? c.g : -1) + 5, 0x27d4eb2f) ^ d; h1 ^= h1 >>> 16; h2 ^= h2 >>> 14; const key = (h1 >>> 0) * 2097152 + (h2 >>> 11); if (seen.has(key)) continue; seen.add(key);
      nx.c[n] = cost[k]; nx.a[n] = a; nx.b[n] = bb; nx.d[n] = d; nx.g[n] = c ? c.g : -1; nx.from[n] = st; nx.cand[n] = c ? q : -1; nx.first[n] = s.first[st] === NONE && c ? c.t : s.first[st]; n++; }
    nx.n = n; steps.push(nx); s = nx;
  }
  // a round ends where it began, more often than not
  let at = -1, m = Infinity; for (let k = 0; k < s.n; k++) { const e = s.first[k] !== NONE && s.g[k] >= 0 ? Math.min(3, Math.max(0, dist(teeAt(gd, s.first[k]), gd.G[s.g[k]]) - 200) / 250) : 0; if (s.c[k] + e < m) { m = s.c[k] + e; at = k; } }
  if (at < 0) return null; const list: (Cand | null)[] = []; for (let i = N - 1, k = at; i >= 0; i--) { const q = steps[i].cand[k]; list.unshift(q >= 0 ? lists[i][q] : null); k = steps[i].from[k]; } return { c: shy ? m - shy.by * list.filter((c, i) => c && shy.list[i]?.g === c.g).length : m, list };
}

type Opt = { fix?: Record<number, string>; quick?: boolean };
/** The whole answer at once. */
export function solveCourse(x: SolveInput, ready?: Ground, opt?: Opt): Solved { const s = solving(x, ready, opt); for (;;) { const r = s.next(); if (r.done) return r.value; } }
/** The same work in pieces of a fraction of a second (each `yield` is a place to let a screen breathe). */
export function* solving(x: SolveInput, ready?: Ground, opt?: Opt): Generator<void, Solved> {
  const r = yield* solveOn(x, ready, opt); if (!r.ok || r.fit <= FAIRWAY_DOUBT || !x.fairways?.length) return r;
  // Where only some of the fairways are drawn, a hole without one looks wrong and the whole round is led astray. When the scorecard fits badly with them and
  // much better without, they are left out, and then nothing is called sure. (Measured on real courses with half their fairways hidden: docs/review/p17/README.md.)
  const bare = yield* solveOn({ ...x, fairways: [] }, undefined, opt); return bare.ok && r.fit > bare.fit * FAIRWAY_RATIO ? { ...bare, sure: 0, holes: bare.holes.map((h) => ({ ...h, sure: false })) } : r;
}
function* solveOn(x: SolveInput, ready?: Ground, opt?: Opt): Generator<void, Solved> {
  const none = (reason: string): Solved => ({ ok: false, reason, cost: 0, fit: 0, holes: [], sure: 0, unusedGreens: [], rounds: [] }), N = x.card.length;
  if (N < 9 || x.card.some((h) => !h.yards.some((y) => y > 40))) return none("The scorecard has no distance for every hole.");
  const gd = ready || prepareGround(x), greens = gd.x.greens; if (greens.length > 96) return none("Too many greens for one course: choose its ground first.");
  if (greens.length < N / 2) return none("Too few greens are on the map.");
  const turn = new Set([x.turn ?? 10].flat()), cands = x.card.map((h, i) => byHouse(gd, candidates(gd, h), x.house, i, N, turn)), clash = clashes(gd, cands);
  const fix = new Map<number, number>(); if (opt?.fix) x.card.forEach((h, i) => { const g = greens.findIndex((q) => q.id === opt.fix![h.num]); if (g >= 0) fix.set(i, g); });
  let best: { c: number; list: (Cand | null)[] } | null = round(gd, cands, clash, turn, SOLVE.BEAM, undefined, fix); yield; if (!best) return none("No round on this ground fits the scorecard.");
  // The same again with one hole's green forbidden, for each hole. Every round found this way speaks about every hole, not only the one it was asked for: a
  // search that keeps the best few can miss what another one finds, and then a hole would look more certain than it is. If one of them beats the best, it is the best.
  const all = [best], tried = new Set<number>(); if (!opt?.quick) for (let pass = 0; pass < 3; pass++) { const b0: { c: number; list: (Cand | null)[] } = best;
    // and a round that keeps away from the best one everywhere at once: the wholly different order of holes that costs nearly the same
    for (const by of SHY) { yield; const r = round(gd, cands, clash, turn, SOLVE.BEAM, undefined, fix, { list: b0.list, by }); if (r) all.push(r); }
    for (let i = 0; i < N; i++) { const c = b0.list[i]; if (!c || fix.has(i) || tried.has(i * 100 + c.g)) continue; tried.add(i * 100 + c.g); yield; const r = round(gd, cands, clash, turn, SOLVE.BEAM_OTHER, new Map([[i, c.g]]), fix); if (r) all.push(r); } const m = all.reduce((a, b) => (b.c < a.c - 1e-6 ? b : a)); if (m === b0) break; best = m; }
  const got = best.list, G = (c: Cand | null) => (c ? greens[c.g].id : null), Tn = (c: Cand | null) => (c && c.t >= 0 ? x.tees[c.t].id : null);
  const path = (c: Cand | null): LL[] => { if (!c) return []; const l = c.anchor >= 0 ? gd.L[c.anchor] : null; if (l) return [...l.q.slice(0, -1).filter((p, i) => i > 0 || c.t < 0).map(gd.ll).reduce<LL[]>((o, p) => [...o, p], c.t >= 0 ? [x.tees[c.t].c] : []), greens[c.g].c]; return [gd.ll(teeAt(gd, c.t)), ...bendsOf(c.way).map(gd.ll), greens[c.g].c]; };
  // The other holes as they are: what another tee of this green, or another way from this tee, would cost more. And the best round that plays this green as another number.
  const leads = (c: Cand | null, i: number, margin: number, fixed: boolean) => { if (!c || c.anchor >= 0) return { tee: c ? 99 : 0, route: c ? 99 : 0, number: margin }; const r1 = (v: number) => Math.round(Math.min(99, v) * 10) / 10, prev = i ? got[i - 1] : null, soft = turn.has(i + 1) ? SOLVE.WALK_TURN : 1, at = (k: Cand) => k.cost + (prev ? interp(SOLVE.WALK, dist(gd.G[prev.g], teeAt(gd, k.t))) * soft : 0), mine = teeAt(gd, c.t);
    const tee = cands[i].reduce((m, k) => (k.g === c.g && dist(teeAt(gd, k.t), mine) > 25 ? Math.min(m, at(k) - at(c)) : m), 99), pts = [mine, ...bendsOf(c.way), gd.G[c.g]], off = (p: P) => pts.slice(1).reduce((m, q, k) => Math.min(m, toSeg(p, pts[k], q)), 1e9), was = wayCost(c.way, c.yd, x.card[i].par);
    const route = gd.ways[c.t * greens.length + c.g].reduce((m, w) => (bendsOf(w).some((p) => off(p) > 25) || (!w.via && bendsOf(c.way).some((p) => toSeg(p, mine, gd.G[c.g]) > 25)) ? Math.min(m, wayCost(w, c.yd, x.card[i].par) - was) : m), 99);
    return { tee: r1(tee), route: r1(route), number: fixed ? 99 : r1(all.reduce((m, r) => (r.list.some((k, j) => j !== i && k?.g === c.g) ? Math.min(m, r.c - best!.c) : m), 99)) }; };
  const holes = got.map((c, i): SolvedHole => {
    const h = x.card[i], fixed = fix.has(i); let margin = 0, other: SolvedHole["other"] = null;
    if (c && fixed) margin = 99; else if (c && !opt?.quick) { let alt: typeof best | null = null; for (const r of all) if (r.list[i]?.g !== c.g && (!alt || r.c < alt.c)) alt = r; const a = alt ? alt.list[i] : null; margin = alt ? Math.round((alt.c - best!.c) * 10) / 10 : 99; if (a) other = { green: G(a), tee: Tn(a), line: path(a), yards: Math.round(a.way.len) }; }
    const p = i ? got[i - 1] : null, walk = c && p ? Math.round(dist(gd.G[p.g], teeAt(gd, c.t))) : null, line = c && c.anchor >= 0 ? gd.L[c.anchor] : null, anchor = line && line.ref != null ? (line.ref === (h.ref ?? h.num) ? "agrees" : "differs") : null;
    // what a person looks at first. The bounds are where each was measured right 19 times in 20 or more (tools/courses/solve.ts, docs/review/p17/README.md)
    const lead = leads(c, i, margin, fixed), weak = c ? ([["its number", lead.number / 4], ["its tee", lead.tee / 2], ["the way it bends", lead.route / 4]] as [string, number][]).sort((a, b) => a[1] - b[1])[0] : null;
    const why = !c ? ["No green and tee on the map fit this hole."] : [`${Math.round(c.way.len)} yards on the map, ${c.yd} on the scorecard${c.way.via2 ? ", with two bends" : c.way.via ? ", with a bend" : ""}`, ...(walk != null ? [`${walk} yards from green ${x.card[i - 1].num}`] : []), ...(anchor === "agrees" ? [`the map calls it ${h.num}`] : anchor === "differs" ? [`the map calls it ${line!.ref}`] : [])];
    return { num: h.num, ...(h.ref ? { ref: h.ref } : {}), green: G(c), tee: Tn(c), line: path(c), yards: c ? Math.round(c.way.len) : null, printed: c ? c.yd : null, walk, margin, lead, sure: false, anchor, why: weak && weak[1] < 1 ? [...why, `Least certain: ${weak[0]}`] : why, other };
  });
  const placed = holes.filter((h) => h.green).length, fit = best.c / N;
  // What OFF_MOST forgave still counts here: a round that needs many fairways nobody drew may be the best there is, but it is not evidence enough to call a hole sure.
  const spared = best.list.reduce((t: number, c: Cand | null) => t + (c && c.yd > 250 ? Math.max(0, c.way.off * SOLVE.OFF - SOLVE.OFF_MOST) : 0), 0) / N;
  for (const h of holes) h.sure = !!h.green && h.margin >= MARGIN_SURE && fit + spared <= FIT_SURE && placed >= N * 0.75;
  const uniq = new Map<string, Round>(); for (const r of all) { const g = r.list.map(G), k = g.join(), had = uniq.get(k); if (!had || r.c < had.cost) uniq.set(k, { cost: r.c, greens: g }); }
  return { ok: true, rounds: [...uniq.values()].sort((a, b) => a.cost - b.cost), cost: Math.round(best.c * 10) / 10, fit: Math.round(fit * 100) / 100, holes, sure: holes.filter((h) => h.sure).length, unusedGreens: greens.filter((g) => !holes.some((h) => h.green === g.id)).map((g) => g.id) };
}

/** What is left of the rounds once some holes are known (hole index -> green), and what that says of every hole: its lead over the best round left that has another green there. */
export function settle(rounds: Round[], known: Map<number, string>): { left: Round[]; margin: number[] } {
  const left = rounds.filter((r) => [...known].every(([i, g]) => r.greens[i] === g)); if (!left.length) return { left, margin: [] };
  return { left, margin: left[0].greens.map((g, i) => (known.has(i) ? 99 : left.reduce((m, r) => (r.greens[i] !== g ? Math.min(m, r.cost - left[0].cost) : m), 99))) };
}
/** The hole whose answer tells most of the rounds apart, the likelier ones counting more: the one to ask a person about first. -1: no answer would change anything. */
export function askFirst(left: Round[], known: Map<number, string>): number {
  let at = -1, most = 0.02; const w = left.map((r) => Math.exp((left[0].cost - r.cost) / 2)), sum = w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < (left[0]?.greens.length || 0); i++) { if (known.has(i)) continue; const m = new Map<string | null, number>(); left.forEach((r, k) => m.set(r.greens[i], (m.get(r.greens[i]) || 0) + w[k] / sum)); const e = -[...m.values()].reduce((a, p) => a + p * Math.log2(p), 0); if (e > most) { most = e; at = i; } }
  return at;
}
