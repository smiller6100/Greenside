// The ground around a green or a tee, drawn from the hole map with the approach at the bottom, to tap a place on. Everything is measured in yards on the spot.
import { useRef } from "react";
import type { LL2, MarkKind } from "../../lib/courseToday";

const R = 6371008.8 * 1.0936133, rad = Math.PI / 180;
type P = [number, number];
export type Frame = { o: LL2; ang: number };
/** Playing direction up: into the green for a pin or a temporary green, off the tee for a tee. */
export function frameOf(h: any, k: MarkKind): Frame | null {
  const l: LL2[] = Array.isArray(h?.line) ? h.line : [], o: LL2 | null = k === "tee" ? h?.tee || l[0] : h?.greenC; if (!o) return null;
  const flat = (p: LL2): P => [(p[1] - o[1]) * rad * R * Math.cos(o[0] * rad), (p[0] - o[0]) * rad * R], far = (q: P) => Math.hypot(q[0], q[1]) > 25;
  const pts = l.map(flat), v = k === "tee" ? pts.find(far) : [...pts].reverse().find(far); if (!v) return { o, ang: 0 }; const [x, y] = k === "tee" ? v : [-v[0], -v[1]]; return { o, ang: Math.atan2(x, y) };
}
export const toXY = (f: Frame, p: LL2): P => { const x = (p[1] - f.o[1]) * rad * R * Math.cos(f.o[0] * rad), y = (p[0] - f.o[0]) * rad * R, c = Math.cos(f.ang), s = Math.sin(f.ang); return [x * c - y * s, x * s + y * c]; };
export const toLL = (f: Frame, [x, y]: P): LL2 => { const c = Math.cos(f.ang), s = Math.sin(f.ang), a = x * c + y * s, b = -x * s + y * c; return [f.o[0] + b / (rad * R), f.o[1] + a / (rad * R * Math.cos(f.o[0] * rad))]; };
/** Where a straight line at `v` (across: true = left to right) enters and leaves the outline, or null when it misses it. */
const cut = (ring: P[], v: number, across: boolean): [number, number] | null => { const i = across ? 1 : 0, j = across ? 0 : 1, l: number[] = []; ring.forEach((a, n) => { const b = ring[(n + 1) % ring.length]; if ((a[i] > v) !== (b[i] > v)) l.push(a[j] + ((v - a[i]) / (b[i] - a[i])) * (b[j] - a[j])); }); return l.length ? [Math.min(...l), Math.max(...l)] : null; };
/** The pin as a pin sheet says it: paces from the front and from the nearer edge; null when it is not on the mapped green. */
export function pinWords(h: any, at: LL2): { front: number; edge: number; side: "left" | "right" | "center"; depth: number } | null {
  const f = frameOf(h, "pin"), g: P[] = f && Array.isArray(h.green) ? h.green.map((p: LL2) => toXY(f, p)) : []; if (!f || g.length < 3) return null; const [x, y] = toXY(f, at), up = cut(g, x, false), over = cut(g, y, true);
  if (!up || !over || y < up[0] || y > up[1] || x < over[0] || x > over[1]) return null; const l = x - over[0], r = over[1] - x;
  return { front: Math.round(y - up[0]), depth: Math.round(up[1] - up[0]), edge: Math.round(Math.min(l, r)), side: Math.abs(l - r) < 2 ? "center" : l < r ? "left" : "right" };
}
export default function GreenSketch({ h, k, at, onPick, label }: { h: any; k: Exclude<MarkKind, "closed">; at: LL2 | null; onPick?: (p: LL2) => void; label: string }) {
  const ref = useRef<SVGSVGElement>(null), f = frameOf(h, k); if (!f) return null;
  const ring = (l: LL2[]) => l.map((p) => toXY(f, p)), green: P[] = Array.isArray(h.green) ? ring(h.green) : [], big = k !== "pin";
  const ext = green.length && !big ? Math.max(14, ...green.map(([x, y]) => Math.max(Math.abs(x), Math.abs(y)))) + 7 : 26, box = big ? { x: -80, y: k === "tee" ? -160 : -45, w: 160, h: 220 } : { x: -ext, y: -ext, w: ext * 2, h: ext * 2 }; // svg's y grows downwards
  const d = (l: P[]) => l.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${(-y).toFixed(1)}`).join("") + "Z", here = at ? toXY(f, at) : null, s = box.w / 100;
  const pick = (x: number, y: number) => onPick?.(toLL(f, [x, y]));
  const tap = (e: React.MouseEvent) => { const r = ref.current!.getBoundingClientRect(), u = Math.max(box.w / r.width, box.h / r.height); pick((e.clientX - r.left - r.width / 2) * u + box.x + box.w / 2, -((e.clientY - r.top - r.height / 2) * u + box.y + box.h / 2)); };
  const key = (e: React.KeyboardEvent) => { const m: Record<string, P> = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }, v = m[e.key]; if (!v) return; e.preventDefault(); const [x, y] = here || [0, 0], n = big ? 5 : 1; pick(x + v[0] * n, y + v[1] * n); };
  const water = (z: any) => z?.kind === "water" || z?.kind === "lateral_water";
  return <svg ref={ref} className="gsk" viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`} role="application" tabIndex={0} aria-label={label} onClick={tap} onKeyDown={key} data-testid="green-sketch">
    {(h.fairways || []).map((l: LL2[], i: number) => <path key={i} d={d(ring(l))} className="fw" />)}
    {(h.hazards || []).filter((z: any) => Array.isArray(z?.poly)).map((z: any, i: number) => <path key={i} d={d(ring(z.poly)) + (z.holes || []).map((q: LL2[]) => d(ring(q))).join("")} fillRule="evenodd" className={water(z) ? "wa" : z.kind === "bunker" ? "bu" : "no"} />)}
    {green.length > 2 && <path d={d(green)} className="gr" />}
    {(h.tees || []).map((l: LL2[], i: number) => <path key={i} d={d(ring(l))} className="te" />)}
    {!big && <><circle r={0.6} className="ce" /><path d={`M0 ${ext - 1} v-4 m-1.6 1.6 l1.6 -1.6 l1.6 1.6`} className="ap" /></>}
    {here && <g transform={`translate(${here[0]} ${-here[1]}) scale(${s})`} className="fl" data-testid="sketch-mark"><circle r={2} className="cup" />{k === "tee" ? <rect x={-5} y={-3.5} width={10} height={7} rx={2} className="flag" /> : <><path d="M0 0V-17" className="pole" /><path d="M0 -17l10 3.6L0 -9.8z" className="flag" /></>}</g>}
  </svg>;
}
