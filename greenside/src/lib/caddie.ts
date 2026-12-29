// P13 I — Smart Caddie: what a shot plays like and which club fits it. Pure and deterministic (no AI, no service).
// Every number is an estimate from the golfer's own carry distances and the conditions actually known; what is not known
// is left out and said so, never filled in. The rules, in order:
//   1. A club is judged by where its ball LANDS and where it stops, not by the nearest printed number.
//   2. The lie limits the choice (a driver is a tee club; no woods or hybrids from sand) and shortens the shot.
//   3. A club that must carry mapped water or sand is suggested only with room to spare, and more room when its distance
//      is an estimate, the wind gusts or GPS is loose. Otherwise the caddie lays up.
//   4. Only MAPPED hazards are known. Ground that is not mapped is "unknown", never assumed to be rough.
import type { Club, ClubType } from "./bag";

export type LL = [number, number]; // [lat, lng]
export type Lie = "tee" | "fairway" | "rough" | "bunker" | "green" | "unknown";
export const LIE_LABEL: Record<Lie, string> = { tee: "Tee", fairway: "Fairway", rough: "Rough", bunker: "Bunker", green: "Green", unknown: "Not sure" };

// ---------------------------------------------------------------- clubs and starter estimates
/** Carry of a standard club against the golfer's own 7 iron, with the usual loft. A STARTING POINT, always labelled an
 *  estimate and always editable: real sets and swings differ. */
export const STANDARD_SET: { type: ClubType; name: string; loft: number | null; ratio: number | null }[] = [
  { type: "driver", name: "Driver", loft: 10.5, ratio: 1.45 }, { type: "wood", name: "3 wood", loft: 15, ratio: 1.33 }, { type: "wood", name: "5 wood", loft: 18, ratio: 1.26 },
  { type: "hybrid", name: "4 hybrid", loft: 22, ratio: 1.19 }, { type: "iron", name: "5 iron", loft: 25, ratio: 1.12 }, { type: "iron", name: "6 iron", loft: 28, ratio: 1.06 },
  { type: "iron", name: "7 iron", loft: 32, ratio: 1 }, { type: "iron", name: "8 iron", loft: 36, ratio: 0.92 }, { type: "iron", name: "9 iron", loft: 41, ratio: 0.84 },
  { type: "wedge", name: "Pitching wedge", loft: 46, ratio: 0.75 }, { type: "wedge", name: "Gap wedge", loft: 50, ratio: 0.67 }, { type: "wedge", name: "Sand wedge", loft: 56, ratio: 0.57 },
  { type: "wedge", name: "Lob wedge", loft: 60, ratio: 0.46 }, { type: "putter", name: "Putter", loft: null, ratio: null },
];
const CURVE = STANDARD_SET.filter((c) => c.loft != null && c.ratio != null).map((c) => [c.loft as number, c.ratio as number] as const);
/** The share of a 7 iron's carry a loft usually gives (straight lines between the standard clubs). */
export function loftRatio(loft: number): number {
  if (loft <= CURVE[0][0]) return CURVE[0][1]; const z = CURVE[CURVE.length - 1]; if (loft >= z[0]) return z[1];
  for (let i = 1; i < CURVE.length; i++) if (loft <= CURVE[i][0]) { const [a, ra] = CURVE[i - 1], [b, rb] = CURVE[i]; return ra + ((loft - a) / (b - a)) * (rb - ra); }
  return z[1];
}
/** The loft on record, else the usual loft of a club with this name ("7 iron", "7i", "PW"). null = cannot tell. */
export function usualLoft(c: { type: ClubType; name: string; loft?: number | null }): number | null {
  if (c.loft != null && Number(c.loft) > 0) return Number(c.loft); if (c.type === "driver") return 10.5; if (c.type === "putter") return null;
  const n = String(c.name || "").toLowerCase(), num = Number(/(\d{1,2})/.exec(n)?.[1]);
  if (c.type === "wood") return ({ 2: 13, 3: 15, 4: 16.5, 5: 18, 7: 21, 9: 24 } as any)[num] ?? null;
  if (c.type === "hybrid") return ({ 2: 17, 3: 19, 4: 22, 5: 25, 6: 28 } as any)[num] ?? null;
  if (c.type === "iron") return ({ 2: 18, 3: 20, 4: 22, 5: 25, 6: 28, 7: 32, 8: 36, 9: 41 } as any)[num] ?? null;
  if (c.type === "wedge") return num >= 44 && num <= 64 ? num : /pitch|^p\b|pw/.test(n) ? 46 : /gap|approach|^[ga]w?\b/.test(n) ? 50 : /sand|^s\b|sw/.test(n) ? 56 : /lob|^l\b|lw/.test(n) ? 60 : null;
  return null;
}
export type CaddieClub = { id: string; name: string; type: ClubType; loft: number | null; carry: number; total: number; /** the carry is not one the golfer gave: more room over trouble, and never a bold line over water */ estimated: boolean; /** `total` was measured: where their tracked shots finish */ fromShots?: boolean };
/** Roll as a share of the carry, on ordinary ground, for a club of this kind. */
export function rollShare(c: { type: ClubType; name: string; loft?: number | null }): number { const loft = usualLoft(c); return c.type === "driver" ? 0.09 : c.type === "wood" ? 0.08 : c.type === "hybrid" ? 0.05 : c.type === "wedge" ? 0.02 : loft != null && loft < 30 ? 0.05 : 0.035; }
/** The carry a total usually means for such a club. Worked out, never measured. */
export const carryOf = (c: { type: ClubType; name: string; loft?: number | null }, total: number): number => Math.round(total / (1 + rollShare(c)));
/** Where the bag says a club finishes: where their shots do, its own total, or its carry with the usual roll. null = the bag does not say. */
export function bagEnd(c: { type: ClubType; name: string; loft?: number | null; carry?: number | null; total?: number | null; fromShots?: boolean }): number | null { const v = Number(c.carry) || 0, t = Number(c.total) || 0; if (c.fromShots && t) return t; return t && t >= v ? t : v ? Math.round(v * (1 + rollShare(c))) : null; }
/** Clubs that can be suggested. A club without its own carry gets an estimate from the golfer's OTHER clubs (never from
 *  an average golfer), and is marked as one. */
export function caddieClubs(bag: Club[]): CaddieClub[] {
  const known = (bag || []).filter((c) => c && c.type !== "putter" && Number(c.carry) > 0);
  const seven = known.map((c) => { const l = usualLoft(c); return l == null ? null : { l, v: Number(c.carry) / loftRatio(l) }; }).filter(Boolean) as { l: number; v: number }[];
  const out: CaddieClub[] = [];
  for (const c of bag || []) {
    if (!c || c.type === "putter") continue; const loft = usualLoft(c); let carry = Number(c.carry) > 0 ? Number(c.carry) : 0; let estimated = !!c.carryEst;
    // Their own shots finish at `total`. A carry longer than that cannot be right for this club, so it is not trusted over water: the carry is worked out from the total, and is an estimate.
    const shotsEnd = c.fromShots && Number(c.total) > 0 ? Number(c.total) : 0; if (shotsEnd && (!carry || carry > shotsEnd)) { carry = carryOf(c, shotsEnd); estimated = true; }
    if (!carry && loft != null && seven.length) { const near = [...seven].sort((a, b) => Math.abs(a.l - loft) - Math.abs(b.l - loft)).slice(0, 2); carry = Math.round((near.reduce((s, x) => s + x.v, 0) / near.length) * loftRatio(loft)); estimated = true; }
    if (!carry) continue;
    const roll = carry * rollShare(c);
    out.push({ id: c.id, name: c.name, type: c.type, loft, carry, total: Number(c.total) >= carry ? Number(c.total) : Math.round(carry + roll), estimated, ...(shotsEnd ? { fromShots: true } : {}) });
  }
  return out.sort((a, b) => b.carry - a.carry);
}

// ---------------------------------------------------------------- geometry (small, local, in yards)
const YD = 1.0936133, RAD = Math.PI / 180;
const local = (o: LL) => { const k = Math.cos(o[0] * RAD) * 111320 * YD, m = 110540 * YD; return (p: LL): [number, number] => [(p[1] - o[1]) * k, (p[0] - o[0]) * m]; };
export const bearingOf = (a: LL, b: LL): number => { const [x, y] = local(a)(b); return ((Math.atan2(x, y) / RAD) + 360) % 360; };
export const ydsOf = (a: LL, b: LL): number => Math.hypot(...local(a)(b));
const inside = (p: [number, number], ring: [number, number][]): boolean => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, yi] = ring[i], [xj, yj] = ring[j]; if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c; } return c; };
const edgeDist = (p: [number, number], ring: [number, number][]): number => { let d = Infinity; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [ax, ay] = ring[j], [bx, by] = ring[i]; const L = (bx - ax) ** 2 + (by - ay) ** 2, t = L ? Math.max(0, Math.min(1, ((p[0] - ax) * (bx - ax) + (p[1] - ay) * (by - ay)) / L)) : 0; d = Math.min(d, Math.hypot(p[0] - ax - t * (bx - ax), p[1] - ay - t * (by - ay))); } return d; };
const okRing = (r: any): r is LL[] => Array.isArray(r) && r.length >= 3 && r.every((p: any) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));
/** A yard-accurate view of the mapped shapes the caddie uses; anything malformed is ignored. */
export type HoleShapes = { tee?: LL | null; tees?: LL[][]; fairways?: LL[][]; rough?: LL[][]; green?: LL[] | null; greenC?: LL | null; line?: LL[]; hazards?: { kind: string; poly: LL[] }[] };

export type LieGuess = { lie: Lie; sure: boolean; why: string };
/** Where the ball probably is. `accYds`: the GPS error radius. Inside a shape by more than that radius = sure. */
export function guessLie(me: LL | null, accYds: number | null, h: HoleShapes): LieGuess {
  if (!me) return { lie: "tee", sure: true, why: "measured from the tee" };
  const acc = accYds != null && Number.isFinite(accYds) ? Math.max(3, accYds) : 8; if (acc > 22) return { lie: "unknown", sure: false, why: "GPS is not accurate enough" };
  const f = local(me), o: [number, number] = [0, 0]; const hit = (rings: any[] | undefined): number => { let best = -Infinity; for (const r of rings || []) if (okRing(r)) { const q = r.map(f), d = edgeDist(o, q); best = Math.max(best, inside(o, q) ? d : -d); } return best; }; // yards inside (+) or outside (-) the nearest such shape
  const cand: [Lie, number][] = [["green", hit(h.green ? [h.green] : [])], ["bunker", hit((h.hazards || []).filter((z) => z?.kind === "bunker").map((z) => z.poly))], ["tee", Math.max(hit(h.tees), h.tee ? 9 - ydsOf(me, h.tee) : -Infinity)], ["fairway", hit(h.fairways)], ["rough", hit(h.rough)]];
  const inn = cand.filter((c) => c[1] > 0); if (!inn.length) return { lie: "unknown", sure: false, why: "this ground is not mapped" };
  const [lie, depth] = inn[0]; const rival = cand.some(([l, d]) => l !== lie && (l === "bunker" || l === "green" || l === "tee") && d > -acc);
  const sure = depth >= acc && !rival; return { lie, sure, why: sure ? "from the map" : "close to an edge" };
}

export type Hazard = { kind: "water" | "bunker"; from: number; to: number };
/** Mapped water and sand on the way to the target: where it starts and ends along the shot, within the width a normal
 *  miss covers. */
export function hazardsOnLine(from: LL, to: LL, h: HoleShapes): Hazard[] {
  const f = local(from), [tx, ty] = f(to), L = Math.hypot(tx, ty); if (L < 20) return []; const ux = tx / L, uy = ty / L, out: Hazard[] = [];
  for (const z of h.hazards || []) {
    if ((z?.kind !== "water" && z?.kind !== "bunker") || !okRing(z.poly)) continue; const pts = z.poly.map((p) => { const [x, y] = f(p); return [x * ux + y * uy, x * uy - y * ux] as [number, number]; }); // [along, across]
    let a = Infinity, b = -Infinity; const add = (d: number, w: number) => { if (d > 0 && Math.abs(w) <= half(d)) { a = Math.min(a, d); b = Math.max(b, d); } }; const half = (d: number) => Math.min(16, 5 + d * 0.05);
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [p, q] = [pts[j], pts[i]], n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 3)); for (let k = 0; k <= n; k++) add(p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n); }
    if (b > a || (b === a && b > 0)) { if (inside([0, 0], pts)) a = 0; if (a < L + 40) out.push({ kind: z.kind, from: Math.round(a), to: Math.round(b) }); }
  }
  return out.sort((x, y) => x.from - y.from);
}

// ---------------------------------------------------------------- conditions
export type Wind = { mph: number; from: number; gust?: number | null };
/** The wind against this shot: + into the golfer, - helping; and across (+ = from the left). */
export function windOnShot(w: Wind | null | undefined, bearing: number | null): { head: number; cross: number } | null {
  if (!w || bearing == null || !(Number(w.mph) >= 0) || !Number.isFinite(Number(w.from))) return null; const r = (Number(w.from) - bearing) * RAD, v = Math.min(40, Number(w.mph)); return { head: Math.cos(r) * v, cross: -Math.sin(r) * v };
}
export type Conditions = { wind?: Wind | null; bearing?: number | null; tempF?: number | null; upFt?: number | null };
/** How much longer (+) or shorter (-) the shot plays, in yards, one line per cause. Rules of thumb on the careful side:
 *  a headwind costs about 1% a mph and a tailwind gives back half that; about 1% per 10 F away from 70 F; 1 yard per
 *  3 ft of climb. A cause worth less than a yard is not mentioned. */
export function playsLike(yds: number, c: Conditions): { yds: number; parts: { k: "wind" | "temp" | "elevation"; yds: number }[] } {
  const parts: { k: "wind" | "temp" | "elevation"; yds: number }[] = []; const add = (k: any, v: number) => { const r = Math.round(v); if (r) parts.push({ k, yds: r }); };
  const w = windOnShot(c.wind, c.bearing ?? null); if (w) add("wind", yds * (w.head > 0 ? w.head * 0.01 : w.head * 0.005));
  if (c.tempF != null && Number.isFinite(Number(c.tempF))) add("temp", yds * 0.001 * Math.max(-35, Math.min(60, 70 - Number(c.tempF))));
  if (c.upFt != null && Number.isFinite(Number(c.upFt))) add("elevation", Number(c.upFt) / 3);
  return { yds: Math.max(1, Math.round(yds) + parts.reduce((s, p) => s + p.yds, 0)), parts };
}

// ---------------------------------------------------------------- the advice
const LIE_K: Record<Lie, (c: CaddieClub) => number> = { // the share of a normal carry this lie gives; 0 = not from here
  tee: () => 1, fairway: (c) => (c.type === "driver" ? 0 : 1), green: () => 0, unknown: (c) => (c.type === "driver" ? 0 : 1),
  rough: (c) => (c.type === "driver" ? 0 : c.type === "wood" ? 0.86 : c.type === "hybrid" ? 0.94 : c.type === "wedge" ? 0.95 : (c.loft ?? 32) < 27 ? 0.87 : 0.92),
  bunker: (c) => (c.type === "driver" || c.type === "wood" || c.type === "hybrid" ? 0 : (c.loft ?? 32) < 27 ? 0 : 0.9),
};
export type Pick = { club: CaddieClub; lands: number; ends: number; kind: "attack" | "layup" | "advance" | "partial"; why: string };
export type Advice = {
  state: "ok" | "no-clubs" | "putt" | "short" | "none"; actual: number; plays: number; parts: { k: "wind" | "temp" | "elevation"; yds: number }[];
  pick: Pick | null; safe: Pick | null; bold: Pick | null; hazards: Hazard[]; notes: string[];
};
export type ShotInput = Conditions & {
  yds: number;                          // to the target
  clubs: CaddieClub[]; lie: Lie; lieSure?: boolean; par?: number | null; accYds?: number | null;
  front?: number | null; back?: number | null; // the green's near and far edge, when the target IS the green
  toGreen?: boolean;                    // the target is the green (not a spot the golfer dragged)
  hazards?: Hazard[]; hazardsKnown?: boolean; // hazardsKnown false: the hole has no mapped shapes at all
};
export function advise(s: ShotInput): Advice {
  const actual = Math.round(Number(s.yds)), notes: string[] = [], none = (state: Advice["state"], extra: Partial<Advice> = {}): Advice => ({ state, actual, plays: actual, parts: [], pick: null, safe: null, bold: null, hazards: [], notes, ...extra });
  if (!Number.isFinite(actual) || actual <= 0) return none("none"); if (s.lie === "green") return none("putt");
  const pl = playsLike(actual, s), k = pl.yds / actual, hz = (s.hazards || []).filter((h) => h.from < actual + 40);
  if (!s.clubs.length) return none("no-clubs", { plays: pl.yds, parts: pl.parts, hazards: hz });
  if (actual < 35) return none("short", { plays: actual, hazards: hz });
  const gust = s.wind && Number(s.wind.gust) > Number(s.wind.mph) + 5 ? Number(s.wind.gust) - Number(s.wind.mph) : 0;
  const room = (c: CaddieClub, d: number) => Math.round(Math.max(8, d * 0.05) + (c.estimated ? d * 0.05 : 0) + d * 0.005 * Math.min(20, gust) + Math.min(10, Math.max(0, (s.accYds ?? 4) - 4)) + (s.lie === "rough" || s.lieSure === false ? d * 0.03 : 0));
  const shot = (c: CaddieClub) => { const f = LIE_K[s.lie](c); if (!f) return null; const lands = (c.carry * f) / k, run = Math.max(0, c.total - c.carry); return { c, lands, ends: lands + run * (s.toGreen && lands > (s.front ?? actual) - 5 ? 0.5 : 1) }; };
  const shots = s.clubs.map(shot).filter(Boolean) as { c: CaddieClub; lands: number; ends: number }[]; if (!shots.length) return none("none", { plays: pl.yds, parts: pl.parts, hazards: hz, notes: ["No club in your bag suits this lie."] });
  const wet = (x: { c: CaddieClub; lands: number; ends: number }, margin = 1) => hz.find((h) => { const m = room(x.c, x.lands) * margin; return h.kind === "water" ? x.lands < h.to + m && x.ends > h.from - m : x.lands > h.from - m / 2 && x.lands < h.to + m / 2; }) || null;
  const water = (x: any, margin = 1) => { const h = wet(x, margin); return h && h.kind === "water" ? h : null; };
  const front = s.toGreen ? s.front ?? actual - 12 : actual - 8, back = s.toGreen ? s.back ?? actual + 12 : actual + 8;
  const mk = (x: { c: CaddieClub; lands: number; ends: number }, kind: Pick["kind"], why: string): Pick => ({ club: x.c, lands: Math.round(x.lands), ends: Math.round(x.ends), kind, why });
  const reach = shots.filter((x) => x.lands >= front - 6), res = (o: Partial<Advice>): Advice => ({ state: "ok", actual, plays: pl.yds, parts: pl.parts, pick: null, safe: null, bold: null, hazards: hz, notes, ...o });
  if (s.lieSure === false && s.lie !== "unknown") notes.push(`Lie is a guess (${LIE_LABEL[s.lie].toLowerCase()}). Tap to change it.`);
  if (shots.some((x) => x.c.estimated && !x.c.fromShots)) notes.push("Some distances are estimates. Add your own in My Bag.");
  if (s.hazardsKnown === false) notes.push("No hazards are mapped on this hole. Check for yourself.");

  if (reach.length) {
    // short of the green costs more than long of centre; a firm long club is less predictable from a poor lie
    const cost = (x: { c: CaddieClub; lands: number; ends: number }) => { const aim = Math.min(actual, back - 5); let v = x.ends < aim ? (aim - x.ends) * 1.5 : x.ends - aim; if (x.lands < front) v += (front - x.lands) * 1.5; if (x.ends > back) v += (x.ends - back) * 1.5; if (s.lie === "rough" && x.c.type === "iron" && (x.c.loft ?? 32) < 27) v += 6; if (x.c.type === "driver" && s.toGreen) v += 4; const h = wet(x); if (h) v += h.kind === "water" ? 1000 : 6; return v; };
    const rank = [...shots].filter((x) => x.lands >= front - 25).sort((a, b) => cost(a) - cost(b)), best = rank.find((x) => !water(x));
    const shortest = shots[shots.length - 1];
    if (best && best === shortest && best.lands > actual + 12) return res({ pick: mk(best, "partial", `Less than a full ${best.c.name}`) });
    if (best && cost(best) < 40) {
      const over = hz.find((h) => h.kind === "water" && best.lands > h.to);
      const pick = mk(best, "attack", over ? `Carries the water at ${over.to} with room` : best.lands < front ? "Lands short and runs on" : "Lands on the number");
      const next = shots[shots.indexOf(best) - 1]; const safe = hz.length && next && !water(next) && next.ends <= back + 4 && front - best.lands > -6 ? mk(next, "attack", "One more club takes the front trouble out") : null;
      return res({ pick, safe });
    }
    // on the green only by risking the water
    const bold = [...reach].sort((a, b) => cost(a) - cost(b)).find((x) => !x.c.estimated && !water(x, 0.4)); const lay = layup(shots, hz, room, wet, actual);
    if (lay) return res({ pick: mk(lay.x, "layup", lay.why), bold: bold ? mk(bold, "attack", "Reaches, with little room over the water") : null });
    if (bold) return res({ notes: [...notes, "Water is in range of every club that fits. Aim away from it."], bold: mk(bold, "attack", "Reaches, with little room over the water") });
    return res({ notes: [...notes, "Water is in range of every club that fits. Aim away from it."] });
  }
  // out of reach: move it forward to a safe place
  const lay = layup(shots, hz, room, wet, actual); if (!lay) return res({ notes: [...notes, "Water is in range of every club that fits. Aim away from it."] });
  const longest = shots[0]; const bold = lay.x !== longest && !longest.c.estimated && !water(longest, 0.4) ? mk(longest, "advance", "Longer, and brings the trouble into play") : null;
  return res({ pick: mk(lay.x, lay.x === longest ? "advance" : "layup", lay.x === longest ? (s.lie === "tee" ? "Longest club, no mapped trouble where it lands" : "Out of reach: longest club for this lie") : lay.why), bold });
}
/** The longest club that stops short of, or lands well past, every mapped hazard, and stops short of the target. */
function layup(shots: { c: CaddieClub; lands: number; ends: number }[], hz: Hazard[], room: (c: CaddieClub, d: number) => number, wet: (x: any, m?: number) => Hazard | null, actual: number) {
  const clear = shots.filter((x) => !wet(x) && x.ends < actual - 5).sort((a, b) => b.ends - a.ends); const left = (x: any) => actual - x.ends, x = clear[0]; if (!x) return null; // closer is easier: it lays up for trouble, never for a "favourite" distance
  const h = hz.find((z) => z.from > x.ends && z.from - x.ends < 60); return { x, why: h ? `Short of the ${h.kind === "water" ? "water" : "bunker"} at ${h.from}` : `Leaves about ${Math.round(left(x) / 5) * 5} in` };
}
/** The four words a golfer reads for the wind: "8 mph into you", "6 mph helping", "10 mph from the left". */
export function windWords(w: Wind | null | undefined, bearing: number | null): string {
  const s = windOnShot(w, bearing); if (!w || !s) return ""; const v = Math.round(w.mph); if (v < 3) return "Calm"; const a = Math.abs(s.head), b = Math.abs(s.cross), side = s.cross > 0 ? "left" : "right";
  if (a >= 2.2 * b) return `${v} mph ${s.head > 0 ? "into you" : "helping"}`; if (b >= 2.2 * a) return `${v} mph from the ${side}`; return `${v} mph ${s.head > 0 ? "into you" : "helping"}, from the ${side}`;
}
