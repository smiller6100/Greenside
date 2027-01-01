// The course as it is today: pins, temporary greens and tees, closed holes, carts, conditions and one notice. Set by the club that keeps the course
// (worker/courseToday.ts), laid over the hole map while it counts, and never written into it: tomorrow the center of the green is where it was.
// A mark belongs to a hole of this course (lib/playedLayout: "white:3", "#12"), never to whatever green lies nearby: two holes can share a green, and the same
// hole is 3 on one layout and 12 on another. It also carries the revision of the map it was placed on. When that hole's map has changed since, the mark counts
// only if it is still the same green and the place still holds there; otherwise it is set again by a person.
import { geoSigOf, geoYards } from "./holeAssoc";
import { normNine } from "./playedLayout";

export type LL2 = [number, number];
export type MarkKind = "pin" | "green" | "tee" | "closed";
export type Mark = { k: MarkKind; /** the hole itself */ pid: string; /** its number on the layout that was asked for */ n: number; nine?: string; /** the center of that hole's green on the map, and the revision of that hole's map, when it was set */ g: LL2; rev: string; at?: LL2; till: number; set: number; /** the server's own: never sent */ by?: string };
export type Said<T> = { v: T; till: number; set: number; by?: string };
export type Today = { marks: Mark[]; cart?: Said<CartRule>; cond: Said<Cond>[]; notice?: Said<string> };
export type Task = { id: string; text: string; n?: number; nine?: string; made: number; done?: number; by?: string; doneBy?: string };
export type CartRule = "path" | "ninety" | "none";
export type Cond = "closed" | "frost" | "aerated" | "lift";
export const CART: Record<CartRule, string> = { path: "Carts on paths only", ninety: "90-degree rule for carts", none: "No carts today" };
export const COND: Record<Cond, string> = { closed: "Course closed", frost: "Frost delay", aerated: "Greens aerated", lift: "Preferred lies" };
export const MARK: Record<MarkKind, string> = { pin: "Pin", green: "Temporary green", tee: "Temporary tee", closed: "Closed" };
const DAY = 86400000;
/** How long a word can count without being said again. */
export const MARK_MAX: Record<MarkKind, number> = { pin: 2 * DAY, green: 200 * DAY, tee: 200 * DAY, closed: 200 * DAY };
export const SAID_MAX = 14 * DAY, NOTICE_LEN = 120, TASK_LEN = 120;
/** A green measured twice has one center within this many yards. */
const SAME_GREEN = 10;

const live = <T extends { till: number }>(x: T | undefined | null, now: number): x is T => !!x && x.till > now;
/** What counts now; null when nothing does. */
export function todayNow(t: Today | null | undefined, now: number): Today | null {
  if (!t) return null; const marks = (t.marks || []).filter((m) => live(m, now)), cond = (t.cond || []).filter((c) => live(c, now) && c.v in COND);
  const out: Today = { marks, cond, ...(live(t.cart, now) && t.cart.v in CART ? { cart: t.cart } : {}), ...(live(t.notice, now) ? { notice: t.notice } : {}) };
  return marks.length || cond.length || out.cart || out.notice ? out : null;
}
/** The holes of a layout as the course itself knows them: the number on that layout, and the hole. `record` is the catalog's own list of holes, `layout` the nines
 *  asked for ("n:white+red") or null for the whole course. Empty when it cannot be told which holes are meant (three nines, none named). */
export function physHoles(record: any[] | null | undefined, layout?: string | null): { n: number; pid: string }[] {
  const all = (Array.isArray(record) ? record : []).filter(Boolean), names = all.map((h) => normNine(h.nine)), nines = [...new Set(names.filter(Boolean))], size = (z: string) => names.filter((x) => x === z).length;
  if (layout) { const out: { n: number; pid: string }[] = []; for (const z of layout.replace(/^n:/, "").split("+")) { if (!nines.includes(z)) return []; const from = out.length; for (let i = 1; i <= size(z); i++) out.push({ n: from + i, pid: `${z}:${i}` }); } return out; }
  if (!nines.length) { const ns = all.map((h) => Number(h.num)); return new Set(ns).size === ns.length ? ns.filter((n) => Number.isInteger(n) && n > 0).map((n) => ({ n, pid: `#${n}` })) : []; }
  if (nines.length > 2 || names.some((x) => !x)) return []; const at: Record<string, number> = {}; return names.map((z, i) => ({ n: i + 1, pid: `${z}:${(at[z] = (at[z] || 0) + 1)}` }));
}
/** The marks of a course on one layout, under that layout's numbers. A nine played twice has its marks twice. */
export const marksOn = (marks: Mark[], record: any[] | null | undefined, layout?: string | null): Mark[] => { const l = physHoles(record, layout); return l.flatMap((h) => marks.filter((m) => m.pid === h.pid).map((m) => { const x: Mark = { ...m, n: h.n }; delete x.nine; return x; })); };
/** The revision of one hole's map: its tee, line, tee boxes and the outline of its green. */
export const holeRev = (h: any): string => geoSigOf([{ ...h, ref: 1 }, { ref: 2, line: Array.isArray(h?.green) ? h.green : [] }]);

const R = 6371008.8 * 1.0936133, rad = Math.PI / 180;
const flat = (o: LL2) => (p: LL2): LL2 => [(p[1] - o[1]) * rad * R * Math.cos(o[0] * rad), (p[0] - o[0]) * rad * R];
const toSeg = ([ax, ay]: LL2, [bx, by]: LL2) => { const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(ax + t * dx, ay + t * dy); };
const ringOk = (l: any): l is LL2[] => Array.isArray(l) && l.length > 2;
const inside = (p: LL2, ring: LL2[]) => { const q = ring.map(flat(p)); let on = false; q.forEach(([ax, ay], i) => { const [bx, by] = q[(i + 1) % q.length]; if ((ay > 0) !== (by > 0) && 0 < ((bx - ax) * -ay) / (by - ay) + ax) on = !on; }); return on; };
const toRing = (p: LL2, ring: LL2[]) => { const q = ring.map(flat(p)); return Math.min(...q.map((a, i) => toSeg(a, q[(i + 1) % q.length]))); };
const toLine = (p: LL2, l: any) => { const q = Array.isArray(l) ? l.map(flat(p)) : []; return q.length ? Math.min(...q.map((a: LL2, i: number) => toSeg(a, q[Math.min(i + 1, q.length - 1)]))) : Infinity; };
export type NoPlace = "no-green" | "off-green" | "too-far" | "other-hole" | "too-near";
/** Whether a place can be this hole's pin, temporary green or temporary tee on this map; null when it can. A cup is cut in the green as it is mapped. A temporary
 *  green or tee is somewhere along its own hole, and not on the green of another. */
export function noPlace(k: MarkKind, p: LL2 | null | undefined, h: any, all: any[]): NoPlace | null {
  if (k === "closed") return null; if (!p || !Array.isArray(h?.greenC)) return "no-green";
  if (k === "pin") return !ringOk(h.green) ? "no-green" : inside(p, h.green) || toRing(p, h.green) <= 1 ? null : "off-green";
  if (all.some((x) => x !== h && Number(x?.ref) !== Number(h.ref) && ringOk(x?.green) && inside(p, x.green) && !(ringOk(h.green) && inside(p, h.green)))) return "other-hole";
  const own = toLine(p, h.line), away = geoYards(p, h.greenC); if (k === "green" && away > 250) return "too-far"; if (k === "tee" && away < 40) return "too-near";
  if (own > 90) return "too-far"; return own > 35 && all.some((x) => x !== h && Number(x?.ref) !== Number(h.ref) && toLine(p, x?.line) < own) ? "other-hole" : null;
}
/** Does this mark count on this map's hole? The number is the layout's (marksOn); the map may have changed since it was set. */
export const markHolds = (m: Mark, h: any, all: any[]): boolean => Number(h?.ref) === m.n && Array.isArray(h.greenC) && all.filter((x) => Number(x?.ref) === m.n).length === 1
  && (m.rev === holeRev(h) ? true : geoYards(m.g, h.greenC) <= SAME_GREEN && (m.k === "closed" || noPlace(m.k, m.at, h, all) === null));
export type HoleDay = { pin?: Mark; green?: Mark; tee?: Mark; closed?: Mark };
export function dayOf(h: any, all: any[], t: Today | null | undefined, now: number): HoleDay | null {
  const d: HoleDay = {}; let any = false; for (const m of t?.marks || []) if (live(m, now) && markHolds(m, h, all)) { d[m.k] = m; any = true; } return any ? d : null;
}
/** The hole as it is played today, as a copy. A pin leaves the green alone. A temporary green has no outline, so it has a center and no front or back. */
export function holeToday<H extends { [k: string]: any }>(h: H, d: HoleDay | null): H {
  if (!d || (!d.green?.at && !d.tee?.at)) return h; const o: any = { ...h }, line: LL2[] = Array.isArray(h.line) ? [...h.line] : [];
  if (d.green?.at) { o.greenC = d.green.at; o.green = null; if (line.length) line[line.length - 1] = d.green.at; }
  if (d.tee?.at) { o.tee = d.tee.at; if (line.length) line[0] = d.tee.at; }
  o.line = line; return o;
}
/** The day's words for the whole course, the ones that matter most first. */
export function saidToday(t: Today | null | undefined, now: number): string[] {
  const x = todayNow(t, now); if (!x) return []; const order = Object.keys(COND);
  return [...[...x.cond].sort((a, b) => order.indexOf(a.v) - order.indexOf(b.v)).map((c) => COND[c.v]), ...(x.cart ? [CART[x.cart.v]] : []), ...(x.notice ? [x.notice.v] : [])];
}
/** The end of the day where the person setting it stands. */
export const endOfDay = (now: number): number => { const d = new Date(now); d.setHours(23, 59, 59, 0); return d.getTime(); };
/** When the next thing ends, so that an open screen lets go of it then. */
export const nextEnd = (t: Today | null | undefined, now: number): number | null => { const x = todayNow(t, now), l = x ? [...x.marks, ...x.cond, ...(x.cart ? [x.cart] : []), ...(x.notice ? [x.notice] : [])].map((y) => y.till) : []; return l.length ? Math.min(...l) : null; };
