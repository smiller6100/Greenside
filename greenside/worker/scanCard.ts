// What a photographed course scorecard says, from the vision models' replies. Pure: the photo is read in worker/index.ts.
//
// A value nobody could read is 0 and stays unknown: a par is never assumed, a stroke index is never worked out from the yardage, and a rating, slope or
// printed total that two readings disagree on is left out. What the card says and what GS2 works out for one round are never the same field.
import { clampPar, isSiRow as isRow, numArr, placeRow, type Kind, type Placed } from "../src/lib/cardRows.ts";
import { applyChoices, applyRows, rowScopes, splitShared, teeKey, type Line } from "../src/lib/cardScope.ts";
export { placeRow };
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
  `Look at this golf scorecard and read ONLY printed values that are not a single tee's yardage. Return STRICT JSON only, in exactly this shape: ` +
  `{"tees":[{"name":"<tee or color name>","rating":<number>,"slope":<number>,"women_rating":<number>,"women_slope":<number>,"out":<number>,"in":<number>,"total":<number>}],"par_out":<number>,"par_in":<number>,"par_total":<number>,` +
  `"lines":[{"label":"<exact printed label>","kind":"yards"|"par"|"handicap","values":[${n} numbers],"two":[{"hole":<number>,"options":[<number>,<number>]}]}]}. ` +
  `"tees" has one entry per yardage row. "rating" is the course rating (like 71.4), "slope" the slope rating (55 to 155), often printed as 71.4/128. "out", "in" and "total" are that row's printed yardage totals. ` +
  `"lines" is EVERY yardage, par and handicap line of the card, from top to bottom, in the order they are printed. Copy each label exactly, with every word and tee name in it (for example "Red Hcp", "Ladies' Handicap", "Handicap"); never add a word that is not printed. Give "values" for par and handicap lines only. A card can print several handicap or par lines: return each one. ` +
  `When every box of a line holds two numbers for two groups (like 13/11 under "M/W"), return it as two lines, labelled Men and Women. ` +
  `"two" is for a single box of that line that prints two values, like par "4/5" on one hole or a yardage "502/613": put 0 in "values" there and both numbers in "options", in the printed order. Leave it out otherwise. ` +
  `Use 0 for anything not printed or not readable. Never work a value out. Return only the JSON.`;
const N = { type: "number" }, NS = { type: "array", items: N }, S = { type: "string" };
export const extrasSchema = { type: "object", properties: { tees: { type: "array", items: { type: "object", properties: { name: S, rating: N, slope: N, women_rating: N, women_slope: N, out: N, in: N, total: N }, required: ["name"] } }, par_out: N, par_in: N, par_total: N,
  lines: { type: "array", items: { type: "object", properties: { label: S, kind: { type: "string", enum: ["yards", "par", "handicap"] }, values: NS, two: { type: "array", items: { type: "object", properties: { hole: N, options: NS }, required: ["hole", "options"] } } }, required: ["label", "kind"] } } }, required: ["tees"] };

/** The 18-hole ratings of a card with separate nines: they are printed for two nines together. */
export const pairsPrompt = `This golf scorecard is of a course with several separate nines. Read ONLY the printed course rating and slope of each pair of nines played together (for example "Red & White"). Return STRICT JSON only: ` +
  `{"pairs":[{"nines":["<nine>","<nine>"],"tee":"<tee or color name>","rating":<number>,"slope":<number>,"women_rating":<number>,"women_slope":<number>}]}. One entry per pair and tee. Use 0 for anything not printed or not readable. Never work a value out. Return only the JSON.`;
export const pairsSchema = { type: "object", properties: { pairs: { type: "array", items: { type: "object", properties: { nines: { type: "array", items: S }, tee: S, rating: N, slope: N, women_rating: N, women_slope: N }, required: ["nines", "tee", "rating", "slope"] } } }, required: ["pairs"] };

const rate = (v: any) => { const n = Math.round(Number(v) * 10) / 10; return n >= 25 && n <= 82 ? n : 0; }, slope = (v: any) => { const n = Number(v); return Number.isInteger(n) && n >= 55 && n <= 155 ? n : 0; }, whole = (v: any) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : 0; };
/** Ratings, slopes, printed totals and a women's row, added to a card that is already read. `reads`: one reply per reader (null = it did not answer).
 *  A rating or slope is kept when no other reading contradicts it; a printed total when OUT and IN add up to it, or two readings agree; another par or
 *  handicap row, a women's rating, or a box that prints two values, only when two readings agree on all of it. Which tees a row belongs to is decided by
 *  its label and its place on the card (src/lib/cardScope.ts), never by its being the second one. `rowsOpen` names the rows nobody can place. */
export function addExtras(card: any, reads: any[]): void {
  let tees: any[] = Array.isArray(card?.tees) ? card.tees : []; const n = Array.isArray(card?.holes) ? card.holes.length : 0, key = (s: any) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "").replace(/tees?$/, ""); if (!n) return;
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
  // every par and handicap line, when the readings give the same card: the same lines, in the same order, with the same values
  const lineOf = (x: any): Line[] => (Array.isArray(x?.lines) ? x.lines : []).slice(0, 40).map((l: any): Line => ({ label: String(l?.label ?? ""), kind: l?.kind === "par" || l?.kind === "handicap" ? l.kind : "yards", ...(l?.kind === "par" || l?.kind === "handicap" ? { values: onHoles(l.values, n, l.kind === "par" ? "par" : "si") } : {}), ...(Array.isArray(l?.two) && l.two.length ? { two: l.two.slice(0, 18).map((c: any) => ({ hole: Number(c?.hole), options: numArr(c?.options).filter(Boolean) })) } : {}) }));
  const said = got.map(lineOf); if (said.length >= 2) { const l = said.map((x) => splitShared(tees, x)); if (l.every((x) => x.map((t) => t.name).join() === l[0].map((t) => t.name).join()) && l[0].length !== tees.length) { card.tees = tees = l[0]; if (!tees.some((t) => t.name === card.defaultTee)) card.defaultTee = tees[0].name; } }
  const names = tees.map((t) => String(t.name)), sig = (l: Line[], k: string) => JSON.stringify([rowScopes(l, k as any, names), l.filter((x) => x.kind === k).map((x) => x.values)]), first = card.holes.map((h: any) => h.si).join();
  if (said.length >= 2 && said.every((l) => l.length)) {
    const agree = (["par", "handicap"] as const).filter((k) => said.every((l) => sig(l, k) === sig(said[0], k))), lines = said[0].filter((l) => l.kind === "yards" || agree.includes(l.kind as any));
    const several = (["par", "handicap"] as const).filter((k) => Math.max(...said.map((l) => l.filter((x) => x.kind === k).length)) > 1);
    const open = [...applyRows(tees, lines), ...several.filter((k) => !agree.includes(k))]; if (open.length) card.rowsOpen = open;
    // a box with two values: only when every reading of that line gives the same two. A par box they do not agree on stays unknown.
    lines.forEach((l) => { const at = said.map((x) => x.filter((q) => q.kind === l.kind)), j = at[0].indexOf(l); l.two = (l.two || []).filter((c) => at.every((x) => teeKey(x[j]?.label) === teeKey(l.label) && (x[j]?.two || []).some((q) => q.hole === c.hole && [...q.options].sort().join() === [...c.options].sort().join()))); });
    applyChoices(tees, lines);
  } else { // a reply in the older shape: a row it calls the women's
    const same = (k: string, ok: (a: number[]) => boolean) => { const a = got.map((x) => numArr(x[k])); return a.length >= 2 && a.every((x) => x.join() === a[0].join()) && ok(a[0]) ? a[0] : null; };
    const wp = same("women_par", (a) => a.length === n && a.every((v) => clampPar(v) > 0)), wh = same("women_handicap", (a) => isRow(a, n));
    applyRows(tees, [...(wp ? [{ label: "Women", kind: "par" as const, values: wp }] : []), ...(wh ? [{ label: "Women", kind: "handicap" as const, values: wh }] : [])]);
  }
  const def = tees.find((t) => t.name === card.defaultTee); if (def) card.holes = def.holes.map((h: any) => ({ ...h })); // the card's own row is its default tee's
  if (card.siUnread && first !== card.holes.map((h: any) => h.si).join() && tees.every((t) => isRow(t.holes.map((h: any) => h.si), n))) delete card.siUnread;
}
/** Ratings printed for two nines together, kept on each tee when two readings agree. */
export function addPairs(card: any, reads: any[]): void {
  const nines: any[] = Array.isArray(card?.nines) ? card.nines : [], got = reads.filter((r) => r && Array.isArray(r.pairs)); if (nines.length < 2 || got.length < 2) return;
  const nm = (x: any) => nines.find((q) => teeKey(q.name) === teeKey(x))?.name, tee = (x: any) => nines.flatMap((q) => q.tees).find((t: any) => teeKey(t.name) === teeKey(x))?.name;
  const rows = got.map((r) => new Map<string, any>(r.pairs.flatMap((p: any): [string, any][] => { const a = (Array.isArray(p?.nines) ? p.nines : []).map(nm), t = tee(p?.tee), rt = rate(p?.rating), sl = slope(p?.slope), wr = rate(p?.women_rating), ws = slope(p?.women_slope); return a.length === 2 && a[0] && a[1] && a[0] !== a[1] && t && rt >= 50 && sl ? [[`${[...a].sort().join("|")}|${t}`, { tee: t, nines: a, rating: rt, slope: sl, ...(wr >= 50 && ws ? { ratings: { F: { rating: wr, slope: ws } } } : {}) }]] : []; })));
  const val = (v: any) => JSON.stringify([v?.rating, v?.slope, v?.ratings?.F?.rating, v?.ratings?.F?.slope]), keep = [...rows[0]].filter(([k, v]) => rows.every((m) => m.has(k) && val(m.get(k)) === val(v))).map(([, v]) => v);
  if (keep.length) card.pairs = keep;
}
/** A par or handicap line on its holes; OUT, IN and TOTAL are nobody's hole. */
const onHoles = (v: any, n: number, k: "par" | "si"): number[] => placeRow(v, n, k).cells;

// Reconcile several independent reads of the stroke-index row: per-column majority vote, each rank once, honoring the
// odd-front/even-back convention when the reads clearly follow it. A hole whose rank was not read stays 0; only when a
// single hole and a single rank are left is that rank the hole's. This is what makes the S.I. row read reliably — one
// read of the whole card treats it as an afterthought, so we read it on its own and cross-check.
export function reconcileSI(cands: number[][], n: number): number[] | null {
  const C = cands.filter((a) => Array.isArray(a) && a.length === n);
  if (!C.length) return null;
  if (n === 9 && C.some((a) => a.some((v) => v > 9))) { // printed with an eighteen's numbers: a hole keeps the number most readings give it, and the row is known only when it is whole
    const v = C[0].map((_, i) => { const m = new Map<number, number>(); for (const a of C) if (a[i]) m.set(a[i], (m.get(a[i]) || 0) + 1); const r = [...m].sort((x, y) => y[1] - x[1]); return r.length && (r.length === 1 || r[0][1] > r[1][1]) ? r[0][0] : 0; });
    return isRow(v, 9) ? v : null;
  }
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
