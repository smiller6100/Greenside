// Setting up a round's course: what is known, what is not, and what is worked out for this round only. PURE.
import { courseAliasKey, tidyCourseName } from "./courseAlias.ts"; // loaded by the server under node type-stripping too

/** Ranks for the holes that have no stroke index, for THIS round's net strokes only: the ranks nobody else has, longest hole first. The ones that are
 *  known are never touched. Nothing is worked out when the known row repeats a rank or no yardage is known. */
export function guessSi(holes: { num: number; si?: number | null; yards?: number | null }[]): Record<number, number> {
  const n = holes.length, known = holes.map((h) => Number(h.si) || 0).filter((v) => v > 0), open = holes.filter((h) => !(Number(h.si) > 0));
  if (!open.length || new Set(known).size !== known.length || known.some((v) => v > n) || !holes.some((h) => Number(h.yards) > 0)) return {};
  const left = Array.from({ length: n }, (_, i) => i + 1).filter((v) => !known.includes(v));
  return Object.fromEntries([...open].sort((a, b) => (Number(b.yards) || 0) - (Number(a.yards) || 0)).map((h, i) => [h.num, left[i]]));
}
/** Is a nine's stroke index row a true 1 to 9? */
export const cleanNine = (si: any[]): boolean => (si || []).length === 9 && new Set(si.map(Number)).size === 9 && si.every((v) => Number(v) >= 1 && Number(v) <= 9);
/** What GS2 already knows of the course that was picked: its name, town, and the pars and hole count on record (`holes` null = not known for sure). */
export interface Picked { name: string; where?: string; pars?: (number | null)[]; holes?: number | null }
/** Is a scanned card the card of the course that was picked? A facility's name is not a course: two names are one course only when neither says more than
 *  the other, or when the holes agree. "same" = yes. "ask" = the golfer says so with one tap. "differs" = the card names another course, or its holes are
 *  not this course's: the golfer may still play it, and it is never kept as this course's card without a person looking (`by`: what differs). */
export function cardFor(read: unknown, card: { par?: number | null }[], picked: Picked): { is: "same" | "ask" | "differs"; by?: "name" | "holes" } {
  const words = (x: unknown) => new Set(courseAliasKey(x).split(" ").filter(Boolean).map((w, i, l) => (l.indexOf(w) === i ? w : `${w}#2`))), B = words(picked.name), town = words(picked.where), A = new Set([...words(read)].filter((w) => B.has(w) || !town.has(w)));
  const more = [...A].filter((w) => !B.has(w)), less = [...B].filter((w) => !A.has(w)); // what only the card says, and what only the picked name says
  let seen = 0, off = 0; card.forEach((h, i) => { const p = Number(picked.pars?.[i]) || 0, q = Number(h.par) || 0; if (p && q) { seen++; if (p !== q) off++; } });
  const count = !!picked.holes && card.length > 0 && picked.holes !== card.length && !(card.length === 9 && picked.holes > 9), agree = !count && seen >= 9 && off * 18 <= seen;
  if (more.length && less.length && !agree) return more.length === less.length && more.every((w) => less.some((v) => oneLetterOff(w, v))) && !(seen >= 6 && off * 5 >= seen) ? { is: "ask" } : { is: "differs", by: "name" };
  if (count || (seen >= 6 && off * 5 >= seen)) return { is: "differs", by: "holes" };
  if (more.length && less.length) return { is: "ask" };
  if (!A.size) return { is: !agree && /\s[\u2014\u2013-]\s/.test(tidyCourseName(picked.name)) ? "ask" : "same" }; // no name on the card, and the picked one is a course of a facility
  return { is: (more.length || less.length) && !agree ? "ask" : "same" };
}
/** A misread or misspelt word, not another one: numbers and short words never count. */
function oneLetterOff(a: string, b: string): boolean {
  if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 1 || /\d/.test(a + b)) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++; let j = 0; while (j < Math.min(a.length, b.length) - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  return Math.max(a.length, b.length) - i - j <= 1;
}
/** Only the map's word for this card: found there and neither scanned nor filled in with its yardages. */
export const onlyMap = (fromMap: boolean, scanned: boolean, holes: { yards?: number | null }[]): boolean => fromMap && !scanned && !(holes.length > 0 && holes.every((h) => Number(h.yards) > 0));
/** The totals a card prints against the sum of its holes, for each tee that has every yardage. */
export function printedTotalNotes(card: { holes: any[]; tees: any[] | null }): { tee: string; field: string; printed: number; holeSum: number }[] {
  const out: any[] = [];
  for (const t of card.tees || []) {
    const th: any[] = Array.isArray(t?.holes) ? t.holes : []; const p = t?.printed; if (!p || !th.length || !th.every((h) => Number.isInteger(h.yards) && h.yards > 0)) continue;
    const n = th.length, half = n === 18 ? 9 : 0;
    const sums: any = { tot: th.reduce((a: number, h: any) => a + h.yards, 0) };
    if (half) { sums.out = th.slice(0, 9).reduce((a: number, h: any) => a + h.yards, 0); sums.in = th.slice(9).reduce((a: number, h: any) => a + h.yards, 0); }
    for (const f of ["out", "in", "tot"]) if (p[f] != null && sums[f] != null && Number(p[f]) !== sums[f]) out.push({ tee: String(t.name), field: f, printed: Number(p[f]), holeSum: sums[f] });
  }
  return out;
}
