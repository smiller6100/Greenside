// One printed or handwritten row of a scorecard, put on its holes. PURE: shared by the course scan (worker/scanCard.ts) and the score scan (scorecardImport.ts).
export const numArr = (a: any): number[] => (Array.isArray(a) ? a.map((v) => Number(v) || 0) : []);
export const clampPar = (p: number) => (Number.isInteger(p) && p >= 3 && p <= 6 ? p : 0); // P11-A: an unreadable par is unknown (0), never 4

/** A whole stroke index row: 1 to n, or on nine holes the odd or the even numbers of an eighteen (7 9 5 15 3 13 11 1 17). */
export const isSiRow = (a: number[], n: number): boolean => a.length === n && new Set(a).size === n && a.every((v) => Number.isInteger(v) && v >= 1) && (a.every((v) => v <= n) || (n === 9 && a.every((v) => v <= 18 && v % 2 === a[0] % 2)));

export type Kind = "par" | "yards" | "si" | "score";
/** One value of one hole, or unknown. */
const cell = (k: Kind, v: number, n: number): number => (k === "par" ? clampPar(v) : Number.isInteger(v) && (k === "si" ? v >= 1 && v <= Math.max(n, 18) /* a nine can print the odd or the even numbers of an eighteen */ : k === "score" ? v >= 1 && v <= 20 : v >= 30 && v <= 800) ? v : 0);
/** Too much for any hole, and what a nine adds up to: only looked at where a card prints a subtotal. */
const nineSum = (k: Kind, v: number) => v >= (k === "par" ? 24 : k === "yards" ? 1000 : 27);
export interface Placed { cells: number[]; out?: number; in?: number; tot?: number; sure: boolean; weak?: boolean }
/** One printed row put on its holes. A row is read left to right, so a hole is known by its COLUMN: a value that cannot be right is unknown where it
 *  stands, and nothing moves up to fill it. The columns that are no hole's (OUT after the ninth, IN and TOTAL after the last) are found by where a card
 *  prints them and by adding up the holes before them. When the columns cannot be told apart (one is missing, or a subtotal stands where a hole
 *  should), the row is not known: `sure` is false and only a front nine that adds up to the OUT printed after it is kept. */
export function placeRow(raw: any, n: number, kind: Kind): Placed {
  const a = numArr(raw), add = (x: number[]) => x.reduce((s, v) => s + v, 0), none = (): Placed => ({ cells: Array(n).fill(0), sure: false });
  if (n === 9 && a.length > 12) { const w = placeRow(a, 18, kind); return { cells: w.cells.slice(0, 9), sure: w.sure }; } // the same nine printed twice
  const fits: (Placed & { bad: number; exact: number })[] = [];
  for (const mid of n === 18 ? [0, 1] : [0]) {
    const end = a.length - n - mid; if (end < 0 || end > 3) continue;
    const h = [...a.slice(0, n === 18 ? 9 : n), ...(n === 18 ? a.slice(9 + mid, 18 + mid) : [])], f = add(h.slice(0, 9)), all = add(h), sums = [f, all - f, all];
    const subs = [...(mid ? [a[9]] : []), ...a.slice(n + mid)]; if (!subs.every((v) => !v || sums.includes(v) || nineSum(kind, v))) continue;
    // a subtotal standing in a hole's place: another column is missing, and nobody can say which
    const at = n === 18 ? [7, 8, 9, 16, 17] : [7, 8]; if (at.some((i) => h[i] && !cell(kind, h[i], n) && (nineSum(kind, h[i]) || h[i] === add(h.slice(0, i)) || (i > 9 && h[i] === add(h.slice(9, i)))))) continue;
    const tail = a.slice(n + mid), big = Math.max(0, ...tail), back = tail.find((v) => v && v !== big);
    fits.push({ cells: h.map((v) => cell(kind, v, n)), sure: true, ...(kind === "si" && n === 18 && !mid && (!h[8] || !h[9]) ? { weak: true } : {}), bad: h.filter((v) => v && !cell(kind, v, n)).length, exact: subs.filter((v) => v && sums.includes(v)).length,
      ...((kind === "par" || kind === "yards") && n === 18 && mid && a[9] && back && a[9] + back === big ? { out: a[9], in: back, tot: big } : {}) });
  }
  fits.sort((x, y) => x.bad - y.bad || y.exact - x.exact);
  const [x, y] = fits; if (x && (!y || y.bad > x.bad || y.exact < x.exact || y.cells.join() === x.cells.join())) { const { bad: _b, exact: _e, ...r } = x; return r; }
  if (!fits.length && n === 18 && (a.length === 9 || (a.length > 9 && a[9] > 0 && a[9] === add(a.slice(0, 9))))) { const w = placeRow(a.slice(0, 9), 9, kind); return { cells: [...w.cells, ...Array(9).fill(0)], sure: false }; }
  return none();
}
/** The same row where a short one is normal (a round that stopped early, a card half in the picture): as it stands when nothing in it can be a total. */
export function rowOnHoles(raw: any, n: number, kind: Kind): number[] {
  const a = numArr(raw), r = placeRow(a, n, kind); return r.sure || a.length > n || a.some((v) => nineSum(kind, v)) ? r.cells : a.map((v) => cell(kind, v, n));
}
