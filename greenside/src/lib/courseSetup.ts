// Setting up a round's course: what is known, what is not, and what is worked out for this round only. PURE.
import { courseAliasKey } from "./courseAlias.ts"; // loaded by the server under node type-stripping too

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
/** Could these two be names of one course? Only "clearly not" matters: two names without one word in common. An unread name says nothing. */
export function namesClash(a: unknown, b: unknown): boolean {
  const w = (x: unknown) => courseAliasKey(x).split(" ").filter((t) => t.length > 2), A = w(a), B = w(b);
  return A.length > 0 && B.length > 0 && !A.some((x) => B.some((y) => x === y || (x.length > 4 && y.length > 4 && (x.includes(y) || y.includes(x)))));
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
