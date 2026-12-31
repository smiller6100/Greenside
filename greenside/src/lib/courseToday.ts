// The course as it is today: pins, temporary greens and tees, closed holes, carts, conditions and one notice. Set by the club that keeps the course
// (worker/courseToday.ts), laid over the hole map while it counts, and never written into it: tomorrow the center of the green is where it was.
// A mark belongs to a green on the ground, not to a number on a card: the same hole is 3 on one layout and 12 on another.
import { geoYards } from "./holeAssoc";

export type LL2 = [number, number];
export type MarkKind = "pin" | "green" | "tee" | "closed";
export type Mark = { k: MarkKind; n: number; nine?: string; /** the center of that hole's green on the map */ g: LL2; at?: LL2; till: number; set: number; /** the server's own: never sent */ by?: string };
export type Said<T> = { v: T; till: number; set: number; by?: string };
export type Today = { marks: Mark[]; cart?: Said<CartRule>; cond: Said<Cond>[]; notice?: Said<string> };
export type Task = { id: string; text: string; n?: number; nine?: string; made: number; done?: number; by?: string; doneBy?: string };
export type CartRule = "path" | "ninety" | "none";
export type Cond = "closed" | "frost" | "aerated" | "lift";
export const CART: Record<CartRule, string> = { path: "Carts on paths only", ninety: "90-degree rule for carts", none: "No carts today" };
export const COND: Record<Cond, string> = { closed: "Course closed", frost: "Frost delay", aerated: "Greens aerated", lift: "Preferred lies" };
export const MARK: Record<MarkKind, string> = { pin: "Pin", green: "Temporary green", tee: "Temporary tee", closed: "Closed" };
const DAY = 86400000;
/** How long a word can count without being said again, and how far from the green's center a place can lie (yards). */
export const MARK_MAX: Record<MarkKind, { ms: number; yds: number }> = { pin: { ms: 2 * DAY, yds: 45 }, green: { ms: 200 * DAY, yds: 250 }, tee: { ms: 200 * DAY, yds: 750 }, closed: { ms: 200 * DAY, yds: 0 } };
export const SAID_MAX = 14 * DAY, NOTICE_LEN = 120, TASK_LEN = 120;
const SAME_GREEN = 40;

const live = <T extends { till: number }>(x: T | undefined | null, now: number): x is T => !!x && x.till > now;
/** What counts now; null when nothing does. */
export function todayNow(t: Today | null | undefined, now: number): Today | null {
  if (!t) return null; const marks = (t.marks || []).filter((m) => live(m, now)), cond = (t.cond || []).filter((c) => live(c, now) && c.v in COND);
  const out: Today = { marks, cond, ...(live(t.cart, now) && t.cart.v in CART ? { cart: t.cart } : {}), ...(live(t.notice, now) ? { notice: t.notice } : {}) };
  return marks.length || cond.length || out.cart || out.notice ? out : null;
}
const place = (n: number) => (n - 1) % 9;
/** Is this mark about this hole of this map? By the green it stands on; the number (counted within its nine) only parts holes that share a green. */
export const markFits = (m: Pick<Mark, "g" | "n">, h: any, all: any[]): boolean => {
  const near = (x: any) => Array.isArray(x?.greenC) && geoYards(m.g, x.greenC) <= SAME_GREEN; if (!near(h)) return false;
  const l = all.filter(near); return l.length === 1 || (place(Number(h.ref)) === place(m.n) && l.filter((x) => place(Number(x.ref)) === place(m.n)).length === 1);
};
export type HoleDay = { pin?: Mark; green?: Mark; tee?: Mark; closed?: Mark };
export function dayOf(h: any, all: any[], t: Today | null | undefined, now: number): HoleDay | null {
  const d: HoleDay = {}; let any = false; for (const m of t?.marks || []) if (live(m, now) && markFits(m, h, all)) { d[m.k] = m; any = true; } return any ? d : null;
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
