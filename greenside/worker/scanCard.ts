// What a photographed course scorecard says, from the vision models' replies. Pure: the photo is read in worker/index.ts.
//
// A value nobody could read is 0 and stays unknown: a par is never assumed, a stroke index is never worked out from the yardage, and a rating, slope or
// printed total that two readings disagree on is left out. What the card says and what GS2 works out for one round are never the same field.
import { clampPar, numArr, placeRow, type Kind, type Placed } from "../src/lib/cardRows.ts";
export { placeRow };
const isRow = (a: number[], n: number) => a.length === n && new Set(a).size === n && a.every((v) => Number.isInteger(v) && v >= 1 && v <= n);
/** The stroke index readings that can be put together. A card prints nothing under OUT in this row, so a blank by the turn is an unread hole or that empty
 *  column with a hole left out before it: such a reading counts only when another one agrees with it. */
export function siReadings(rows: (Placed | null)[]): number[][] {
  const r = rows.filter((x): x is Placed => !!x && x.sure);
  return r.filter((x) => !x.weak || r.some((o) => o !== x && x.cells.every((v, i) => !v || !o.cells[i] || v === o.cells[i]))).map((x) => x.cells);
}
/** A row given whole, or as its front and its back nine. null = the reply has no such row. */
function rowOf(one: any, f: any, b: any, n: number, kind: Kind): Placed | null {
  if (Array.isArray(one) && one.length) return placeRow(one, n, kind);
  const F = Array.isArray(f) && f.length ? f : null, B = Array.isArray(b) && b.length ? b : null; if (!F && !B) return null;
  const x = F ? placeRow(F, 9, kind) : null, y = B && n === 18 ? placeRow(B, 9, kind) : null, nil = Array(9).fill(0);
  return { cells: n === 18 ? [...(x?.cells || nil), ...(y?.cells || nil)] : x?.cells || nil, sure: n === 18 ? !!x?.sure && !!y?.sure : !!x?.sure };
}
type Built = { score: number; siOk: boolean; payload: any } | null;

/** A {nines:[...]} reply for a 27-hole card: each nine's own par, stroke index 1 to 9 and tees. */
export function buildNines(parsed: any): Built {
  const ninesIn = Array.isArray(parsed?.nines) ? parsed.nines : []; if (!ninesIn.length) return null;
  let read = true; // every nine's stroke index read as a clean 1..9
  const nn = ninesIn.slice(0, 4).map((nine: any, idx: number) => {
    const par = placeRow(nine.par, 9, "par").cells, hcp = placeRow(nine.handicap, 9, "si").cells, clean = isRow(hcp, 9); if (!clean) read = false;
    const tees = (Array.isArray(nine.tees) ? nine.tees : []).map((t: any) => ({ name: String(t.name || "Tee").trim() || "Tee", yards: placeRow(t.yards, 9, "yards").cells })).filter((t: any) => t.yards.some((y: number) => y > 0));
    return { name: String(nine.name || `Nine ${idx + 1}`).trim() || `Nine ${idx + 1}`, par, si: clean ? hcp : Array(9).fill(0), tees };
  }).filter((n: any) => n.tees.length || n.par.some((p: number) => p > 0));
  if (!nn.length) return null;
  const cells = nn.reduce((s: number, n: any) => s + n.tees.reduce((a: number, t: any) => a + t.yards.filter((y: number) => y > 0).length, 0), 0);
  return { score: 5000 + cells + (read ? 3000 : 0), siOk: read, payload: { multiNine: true, name: typeof parsed?.name === "string" ? parsed.name : "", nines: nn } };
}

/** One reply for a nine- or eighteen-hole card as tees and holes, with a quality score; null when nothing is usable. */
export function buildCard(parsed: any, HOLES: number): Built {
  if (!parsed) return null;
  let teesIn: any[] = Array.isArray(parsed.tees) ? parsed.tees : []; const each: any[] | null = Array.isArray(parsed.holes) ? parsed.holes : null;
  if (!teesIn.length && each) teesIn = [{ name: "Tees", yards: each.map((h: any) => h?.yards) }];
  const parIn = [Array.isArray(parsed.par) && parsed.par.length ? parsed.par : each?.map((h: any) => h?.par), parsed.par_front, parsed.par_back], siIn = [parsed.handicap, parsed.hcp_front, parsed.hcp_back];
  const len = (one: any, f: any, b: any) => (Array.isArray(one) && one.length ? one.length : (f?.length ? 9 : 0) + (b?.length ? 9 : 0)), most = Math.max(0, len(parIn[0], parIn[1], parIn[2]), len(siIn[0], siIn[1], siIn[2]), ...teesIn.map((t) => len(t?.yards, t?.front, t?.back)));
  if (!most) return null; const n = HOLES === 9 || most <= 12 ? 9 : 18; // a nine is at most nine holes and its totals
  const par = rowOf(parIn[0], parIn[1], parIn[2], n, "par"), hcp = rowOf(siIn[0], siIn[1], siIn[2], n, "si")?.cells || [];
  const rows = (y: number[]) => Array.from({ length: n }, (_, i) => ({ num: i + 1, par: par?.cells[i] || 0, yards: y[i] || 0, si: 0 }));
  let teeData: any[] = teesIn.map((t) => { const y = rowOf(t?.yards, t?.front, t?.back, n, "yards"), holes = rows(y?.cells || []); return { ...(y?.tot ? { printed: { out: y.out, in: y.in, tot: y.tot } } : {}), name: String(t?.name || "Tee").trim() || "Tee", total: holes.reduce((s: number, h: any) => s + h.yards, 0), given: numArr(t?.yards?.length ? t.yards : [...(t?.front || []), ...(t?.back || [])]).filter(Boolean).length, holes }; });
  if (!teeData.length) teeData = [{ name: "Scanned", total: 0, holes: rows([]) }];
  // Drop partial/stray rows (e.g. a lone "124" in an unfinished row) once we have a real tee.
  const filledOf = (t: any) => t.holes.filter((h: any) => h.yards > 0).length;
  if (Math.max(0, ...teeData.map(filledOf)) >= Math.ceil(n / 2)) teeData = teeData.filter((t) => filledOf(t) >= Math.ceil(n / 2) || t.given >= Math.ceil(n / 2)); // a full row whose columns could not be told apart stays, to be filled in
  teeData.forEach((t) => { delete t.given; });
  // Number unlabeled or duplicate tees (cards often label only the first row), longest first.
  const nm = teeData.map((t) => t.name);
  if (teeData.length > 1 && (nm.some((x) => !x || /^(tee|tees|scanned|yards?|yardage)$/i.test(x)) || new Set(nm).size !== nm.length)) [...teeData].sort((a, b) => b.total - a.total).forEach((t, i) => { t.name = `Tee ${i + 1}`; });
  const siOk = isRow(hcp, n); if (siOk) teeData.forEach((t) => t.holes.forEach((h: any, i: number) => { h.si = hcp[i]; }));
  const full = teeData.filter((t) => t.total > 0), sorted = [...(full.length ? full : teeData)].sort((a, b) => b.total - a.total), def = sorted[Math.floor(sorted.length / 2)] || teeData[0], cells = teeData.reduce((s, t) => s + filledOf(t), 0);
  return { score: teeData.filter((t) => t.total > 0).length * 1000 + cells + (siOk ? 3000 : 0), siOk, // yardages, and a clean 1..N stroke index read off the card
    payload: { name: typeof parsed.name === "string" ? parsed.name : "", holes: def.holes, tees: teeData, defaultTee: def.name, ...(par?.tot ? { printedPar: { out: par.out, in: par.in, tot: par.tot } } : {}), ...(siOk ? {} : { siUnread: true }) } };
}

export const extrasPrompt = (n: number) =>
  `Look at this golf scorecard and read ONLY printed values that are not a single hole's. Return STRICT JSON only, in exactly this shape: ` +
  `{"tees":[{"name":"<tee or color name>","rating":<number>,"slope":<number>,"women_rating":<number>,"women_slope":<number>,"out":<number>,"in":<number>,"total":<number>}],"par_out":<number>,"par_in":<number>,"par_total":<number>,"women_par":[${n} numbers],"women_handicap":[${n} numbers]}. ` +
  `One entry per yardage row. "rating" is the course rating (like 71.4), "slope" the slope rating (55 to 155), often printed as 71.4/128. "out", "in" and "total" are that row's printed yardage totals. ` +
  `"women_par" and "women_handicap" are ONLY for a separate row the card labels Women, Ladies or L; when there is none return []. ` +
  `Use 0 for anything not printed or not readable. Never work a value out. Return only the JSON.`;
const N = { type: "number" }, NS = { type: "array", items: N };
export const extrasSchema = { type: "object", properties: { tees: { type: "array", items: { type: "object", properties: { name: { type: "string" }, rating: N, slope: N, women_rating: N, women_slope: N, out: N, in: N, total: N }, required: ["name"] } }, par_out: N, par_in: N, par_total: N, women_par: NS, women_handicap: NS }, required: ["tees"] };

const rate = (v: any) => { const n = Math.round(Number(v) * 10) / 10; return n >= 25 && n <= 82 ? n : 0; }, slope = (v: any) => { const n = Number(v); return Number.isInteger(n) && n >= 55 && n <= 155 ? n : 0; }, whole = (v: any) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : 0; };
/** Ratings, slopes, printed totals and a women's row, added to a card that is already read. `reads`: one reply per reader (null = it did not answer).
 *  A rating or slope is kept when no other reading contradicts it; a printed total when OUT and IN add up to it, or two readings agree; a women's row,
 *  or a women's rating, only when two readings agree on all of it and it differs from the first row. */
export function addExtras(card: any, reads: any[]): void {
  const tees: any[] = Array.isArray(card?.tees) ? card.tees : [], n = Array.isArray(card?.holes) ? card.holes.length : 0, key = (s: any) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "").replace(/tees?$/, ""); if (!n) return;
  const got = reads.filter((r) => r && typeof r === "object"), one = (v: number[]) => { const k = [...new Set(v.filter(Boolean))]; return k.length === 1 ? k[0] : 0; }, two = (v: number[]) => (v.length >= 2 && v.every((x) => x && x === v[0]) ? v[0] : 0);
  const rowOf = (r: any, t: any) => { const l = (Array.isArray(r.tees) ? r.tees : []).filter((x: any) => key(x?.name) && key(x.name) === key(t.name)); return l.length === 1 ? l[0] : null; };
  const sums = (r: any[], o: string, i: string, t: string) => { const v = (k: string) => r.map((x) => whole(x?.[k])), out = one(v(o)), inn = one(v(i)), tot = one(v(t)); return n === 18 && out && inn && tot && out + inn === tot ? { out, in: inn, tot } : two(v(t)) ? { tot: two(v(t)) } : null; };
  for (const t of tees) {
    const r = got.map((x) => rowOf(x, t)).filter(Boolean); if (!r.length) continue;
    const rt = one(r.map((x) => rate(x.rating))), sl = one(r.map((x) => slope(x.slope))), wr = two(r.map((x) => rate(x.women_rating))), ws = two(r.map((x) => slope(x.women_slope)));
    if (rt) t.rating = rt; if (sl) t.slope = sl; if (wr && ws && (wr !== rt || ws !== sl)) t.ratings = { F: { rating: wr, slope: ws } };
    const p = sums(r, "out", "in", "total"); if (p && t.total > 0) t.printed = p;
  }
  const p = sums(got, "par_out", "par_in", "par_total"); if (p && p.tot >= 27 && p.tot <= 108) card.printedPar = p;
  const same = (k: string, ok: (a: number[]) => boolean) => { const a = got.map((x) => numArr(x[k])); return a.length >= 2 && a.every((x) => x.join() === a[0].join()) && ok(a[0]) ? a[0] : null; };
  const wp = same("women_par", (a) => a.length === n && a.every((v) => clampPar(v) > 0)), wh = same("women_handicap", (a) => isRow(a, n)), first = (k: "par" | "si") => card.holes.map((h: any) => h[k]).join();
  const par = wp && wp.join() !== first("par") ? wp : null, si = wh && wh.join() !== first("si") ? wh : null;
  if (par || si) for (const t of tees) t.holes = t.holes.map((h: any, i: number) => ({ ...h, byCat: { F: { ...(par ? { par: par[i] } : {}), ...(si ? { si: si[i] } : {}) } } }));
}

// Reconcile several independent reads of the stroke-index row: per-column majority vote, each rank once, honoring the
// odd-front/even-back convention when the reads clearly follow it. A hole whose rank was not read stays 0; only when a
// single hole and a single rank are left is that rank the hole's. This is what makes the S.I. row read reliably — one
// read of the whole card treats it as an afterthought, so we read it on its own and cross-check.
export function reconcileSI(cands: number[][], n: number): number[] | null {
  const C = cands.filter((a) => Array.isArray(a) && a.length === n);
  if (!C.length) return null;
  const voted = new Array(n).fill(0), conf = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    const counts = new Map<number, number>();
    for (const a of C) { const v = a[i]; if (v >= 1 && v <= n) counts.set(v, (counts.get(v) || 0) + 1); }
    let bv = 0, bc = 0;
    for (const [v, c] of counts) { if (c > bc || (c === bc && v < bv)) { bv = v; bc = c; } }
    voted[i] = bv; conf[i] = bc;
  }
  let parityFront = 0;
  if (n === 18) {
    let oF = 0, eF = 0, oB = 0, eB = 0;
    for (let i = 0; i < 9; i++) if (voted[i]) (voted[i] % 2 ? oF++ : eF++);
    for (let i = 9; i < 18; i++) if (voted[i]) (voted[i] % 2 ? oB++ : eB++);
    if (oF >= 7 && eB >= 7) parityFront = 1; else if (eF >= 7 && oB >= 7) parityFront = -1;
  }
  const wantOdd = (i: number) => { if (!parityFront) return null; const front = i < 9; return parityFront === 1 ? front : !front; };
  const okParity = (i: number, v: number) => { const w = wantOdd(i); return w === null || w === (v % 2 === 1); };
  const assigned = new Array(n).fill(0); const taken = new Set<number>();
  const order = [...Array(n).keys()].sort((a, b) => conf[b] - conf[a]);
  for (const i of order) { const v = voted[i]; if (v >= 1 && v <= n && !taken.has(v) && okParity(i, v)) { assigned[i] = v; taken.add(v); } }
  const open: number[] = []; for (let i = 0; i < n; i++) if (!assigned[i]) open.push(i);
  const missing: number[] = []; for (let v = 1; v <= n; v++) if (!taken.has(v)) missing.push(v);
  if (open.length === 1) assigned[open[0]] = missing[0];
  return assigned.some((v) => v > 0) ? assigned : null;
}
