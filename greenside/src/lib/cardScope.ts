// Which tees a printed par or handicap row belongs to, and the other things a scorecard prints beside one plain row. PURE; shared by the scan, the
// editor, the server's checks and play.
//
// A second handicap (or par) row is NOT a women's row because it is the second one, or the lowest one. It is a women's row only when its label says so.
//   labelled with tees        "Red Hcp", "White/Blue Hcp", "Lake/Oak"        the row of those tees
//   labelled Women / Ladies   "Ladies' HCP", the W half of "M/W"             the category row (hole.byCat.F) of every tee, or of the tees it names
//   not labelled              one row: every tee without a row of its own. Several rows and as many groups of tees between them: in order, each
//                             row belongs to its group. Anything else is not known, and is left for a person.
//
// Stored on a tee, beside the plain values (nothing here is ever worked out, and none of it is used where it does not apply):
//   hole.alt   { par: [4, 5], yards: [502, 613] }   both values the card prints. `par` stays empty until someone says which one this tee plays.
//   tee.pairs  [{ nines: ["Red", "White"], rating, slope, ratings? }]        the 18-hole rating of two nines played together, in either order.
//   tee.twice  { rating, slope, ratings?, si: [first nine..., second nine...], printed? }  a nine-hole course printed as 18: the same nine again. Its
//              rating belongs to 18 holes and is never given to nine.
import { numArr, clampPar } from "./cardRows.ts";

export type Scope = { tees: string[] | null; cat: "F" | null }; // tees null = every tee that has no row of its own
export type Line = { label: string; kind: "yards" | "par" | "handicap" | "blank"; values?: any; two?: { hole: number; options: number[] }[] /* boxes of this line that print two values */ };
export const teeKey = (s: unknown) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "").replace(/(tees?|course)$/, "");
const WOMEN = /\b(women'?s?|womens|ladies'?|lady'?s?|ladys|female|w|l|f)\b/i, MEN = /\b(men'?s?|mens|gentlemen'?s?|male|m)\b/i;
const NOISE = /\b(hole|handicaps?|hcps?|hdcps?|hdcp|h\.c\.p\.?|stroke|strokes|index|s\.?i\.?|par|pars|tees?|course|rating|slope)\b/gi;

/** What a row's own label says. `tees` empty = the label names none. */
export function labelScope(label: unknown, names: string[]): { tees: string[]; cat: "F" | "M" | null } {
  const by = new Map(names.map((n) => [teeKey(n), n])), init = (x: string) => x.split(/\s*[\/&+]\s*/).map((q) => q.trim()[0]?.toUpperCase() || "").join("/");
  // "B/W" beside a blue and a white tee is Blue/White, not blue and women: two letters that both begin a tee's name are those tees, unless they are "M/W" itself.
  const raw = String(label ?? "").replace(/[\u2018\u2019`]/g, "'").replace(NOISE, " ").replace(/\b([A-Z])\/([A-Z])\b/g, (all, x: string, y: string) => { if (/[MWLF]/.test(x) && /[MWLF]/.test(y)) return all;
    const both = names.filter((n) => init(n) === `${x}/${y}`), one = [x, y].map((c) => names.filter((n) => !/[\/&+]/.test(n) && n[0]?.toUpperCase() === c)); return both.length === 1 ? both[0] : !both.length && one.every((l) => l.length === 1) ? `${one[0][0]}/${one[1][0]}` : all; });
  const w = WOMEN.test(raw), m = MEN.test(raw.replace(/wo?men'?s?|womens/gi, " "));
  const rest = raw.replace(new RegExp(WOMEN.source, "gi"), " ").replace(new RegExp(MEN.source, "gi"), " ").trim();
  const whole = by.get(teeKey(rest)); let tees = whole ? [whole] : [];
  if (!tees.length && teeKey(rest)) { const list = rest.split(/\s*[,&+]\s*|\s+-\s+|\s+and\s+/i).map(teeKey).filter(Boolean); if (list.length > 1 && list.every((p) => by.has(p))) tees = [...new Set(list.map((p) => by.get(p)!))]; }
  if (!tees.length && teeKey(rest)) { const parts = rest.split(/\s*[\/&,+]\s*|\s+and\s+/i).map(teeKey).filter(Boolean); if (parts.length && parts.every((p) => by.has(p))) tees = [...new Set(parts.map((p) => by.get(p)!))]; }
  return { tees, cat: w && !m ? "F" : m && !w ? "M" : null };
}

/** The scope of every par or handicap line, in the order they are printed. null = nobody can say from the card's layout. */
export function rowScopes(lines: Line[], kind: "par" | "handicap", names: string[]): (Scope | null)[] {
  const rows = lines.filter((l) => l.kind === kind), said = rows.map((l) => labelScope(l.label, names)), out: (Scope | null)[] = said.map((s) => (s.cat === "F" ? { tees: s.tees.length ? s.tees : null, cat: "F" } : s.tees.length ? { tees: s.tees, cat: null } : null));
  const open = said.map((s, i) => (out[i] ? -1 : i)).filter((i) => i >= 0), men = open.filter((i) => said[i].cat === "M");
  if (open.length === 1) out[open[0]] = { tees: null, cat: null };
  else if (men.length === 1 && open.length === 2 && said.some((s) => s.cat === "F")) { /* a men's row, a women's row and one more nobody can place */ out[men[0]] = { tees: null, cat: null }; }
  else if (open.length > 1) {
    const mine = new Set(out.flatMap((s) => (s && !s.cat ? s.tees || [] : []))), groups: string[][] = [[]]; // the tees between one of these rows and the next
    for (const l of lines) { if (l.kind === kind && open.includes(rows.indexOf(l))) { if (groups[groups.length - 1].length) groups.push([]); } else if (l.kind === "yards") { const n = names.find((x) => teeKey(x) === teeKey(l.label)), l0 = n ? [n] : names.filter((x) => String(l.label).split(/\s*[\/&+]\s*/).some((p) => teeKey(p) === teeKey(x))); for (const x of l0) if (!mine.has(x)) groups[groups.length - 1].push(x); } }
    const g = groups.filter((x) => x.length); if (g.length === open.length) open.forEach((i, j) => { out[i] = { tees: g[j], cat: null }; });
  }
  return out;
}

type Tee = { name: string; holes?: any[]; [k: string]: any };
/** One yardage line for two tees ("Red/Gold") whose par or handicap rows are printed apart ("Red Hcp", "Gold Hcp"): they are two tees of the same length. */
export function splitShared(tees: Tee[], lines: Line[]): Tee[] {
  return tees.flatMap((t) => { const parts = String(t.name).split(/\s*[\/&+]\s*/).map((x) => x.trim()).filter(Boolean); if (parts.length < 2 || parts.some((p) => tees.some((o) => o !== t && teeKey(o.name) === teeKey(p)))) return [t];
    const said = new Set(lines.filter((l) => l.kind === "par" || l.kind === "handicap").flatMap((l) => { const s = labelScope(l.label, parts); return s.tees.length === 1 ? s.tees : []; })); if (said.size < 2) return [t];
    return parts.map((name) => ({ ...t, name, holes: (t.holes || []).map((h) => ({ ...h })) })); });
}
/** Puts a card's printed rows on its tees. Only rows the readings agree on should be passed. Returns the kinds a person has to sort out. */
export function applyRows(tees: Tee[], lines: Line[]): ("par" | "handicap")[] {
  const names = tees.map((t) => String(t.name)), n = tees[0]?.holes?.length || 0, left: ("par" | "handicap")[] = []; if (!n) return left;
  for (const kind of ["par", "handicap"] as const) {
    const rows = lines.filter((l) => l.kind === kind), f = kind === "par" ? "par" : "si", sc = rowScopes(lines, kind, names), vals = rows.map((l) => numArr(l.values));
    const good = (v: number[]) => v.length === n && (kind === "par" ? v.some((p) => clampPar(p) > 0) : new Set(v).size === n && v.every((x) => Number.isInteger(x) && x >= 1 && x <= 18)); // (a nine can print an eighteen's numbers: 7 9 5 15 ...)
    if (sc.some((s) => !s)) left.push(kind);
    const own = new Set(sc.flatMap((s) => (s && !s.cat ? s.tees || [] : [])));
    // the tees' own rows first, so that a women's row is compared with the row its tee really has
    [...sc.keys()].sort((a, b) => Number(!!sc[a]?.cat) - Number(!!sc[b]?.cat) || Number(!!sc[a]?.tees) - Number(!!sc[b]?.tees)).forEach((i) => { const s = sc[i], v = vals[i]; if (!s || !good(v)) return;
      for (const t of tees) { if (s.tees ? !s.tees.includes(t.name) : !s.cat && own.has(t.name)) continue;
        if (!s.cat) { t.holes = t.holes!.map((h, k) => (kind === "par" && !clampPar(v[k]) ? (s.tees ? { ...h, par: 0 } : h) /* a row of these tees only: another row's par is not theirs */ : { ...h, [f]: v[k] })); continue; }
        const same = t.holes!.every((h, k) => !v[k] || Number(h[f]) === v[k]);
        t.holes = t.holes!.map((h, k) => { const { [f]: _o, ...o } = h.byCat?.F || {}, F = same ? o : { ...o, [f]: kind === "par" ? clampPar(v[k]) || h.par : v[k] }, { byCat: _b, ...r } = h; return Object.keys(F).length ? { ...r, byCat: { ...(h.byCat || {}), F } } : r; }); } });
    // "Blue/White Par" and "Ladies Par": the only par the card prints for the red tee is the one that says ladies, so that is the red tee's par.
    if (kind === "par" && !left.includes("par")) for (const t of tees) if (!sc.some((q) => q && !q.cat && (!q.tees || q.tees.includes(t.name))) /* (a row of its own that could not be read is not a row it does not have) */ && t.holes!.every((h) => !clampPar(h.par) && clampPar(h.byCat?.F?.par))) t.holes = t.holes!.map((h) => { const { par, ...o } = h.byCat.F, { byCat: _b, ...r } = h; return { ...r, par, ...(Object.keys(o).length ? { byCat: { ...h.byCat, F: o } } : {}) }; });
    // The same for stroke indexes, where the other tees have a row that names them ("Blue/White Hdcp", "Gold Hdcp", "Ladies' Hdcp"): the red tee's only one is the ladies'.
    if (kind === "handicap" && own.size && !left.includes("handicap")) for (const t of tees) if (!own.has(t.name) && !sc.some((q) => q && !q.cat && !q.tees) && t.holes!.every((h) => !h.si && h.byCat?.F?.si)) t.holes = t.holes!.map((h) => { const { si, ...o } = h.byCat.F, { byCat: _b, ...r } = h; return { ...r, si, ...(Object.keys(o).length ? { byCat: { ...h.byCat, F: o } } : {}) }; });
  }
  return left;
}

/** The tees that share one printed row: [{ tees: ["Blue", "White"] }, { tees: ["Red", "Gold"] }]. */
export function rowGroups(tees: Tee[], f: "par" | "si"): string[][] {
  const g = new Map<string, string[]>(); for (const t of tees) { const k = (t.holes || []).map((h: any) => h?.[f] || 0).join(); g.set(k, [...(g.get(k) || []), t.name]); } return [...g.values()];
}

const has = (l: unknown): l is number[] => Array.isArray(l) && l.length >= 2;
/** Holes whose card prints two pars for this tee and nobody has said which one is played. */
export const openPars = (holes: any[] | null | undefined): { num: number; nine?: string | null; options: number[] }[] => (holes || []).filter((h) => h && !clampPar(Number(h.par)) && has(h.alt?.par)).map((h) => ({ num: Number(h.num), nine: h.nine ?? null, options: h.alt.par }));

/** A label that names men and women, one after the other: which comes first. */
const sidesOf = (label: unknown): "MF" | "FM" | null => { const m = /\b(men'?s?|m)\b\s*(?:[\/&,]|and)\s*\b(women'?s?|ladies'?|w|l)\b/i.test(String(label)), f = /\b(women'?s?|ladies'?|w|l)\b\s*(?:[\/&,]|and)\s*\b(men'?s?|m)\b/i.test(String(label)); return m && !f ? "MF" : f && !m ? "FM" : null; };
/** Boxes that print two values ("4/5" on 18, "502/613" on 3), put on the tees of their line. A par read as one of the two is open again: which one is
 *  played is not for a reader to decide. A yardage keeps the first one printed. */
export function applyChoices(tees: Tee[], lines: Line[]): void {
  const names = tees.map((t) => String(t.name)), rows = lines.filter((l) => l.kind === "par"), sc = rowScopes(lines, "par", names), own = new Set(sc.flatMap((x) => (x && !x.cat ? x.tees || [] : [])));
  // "Par Men/Women" with "4/5" in a box: not a choice, the men's par and the women's, in the order the label names them.
  const both = new Set(rows.filter((l) => l.two?.length && l.two.every((c) => c.options?.length === 2) && sidesOf(l.label)));
  for (const l of both) { const s = sc[rows.indexOf(l)], f = sidesOf(l.label) === "FM" ? 1 : 0, at = new Map(l.two!.map((c) => [Number(c.hole) - 1, numArr(c.options).map((v) => clampPar(v))])); if (!s || s.cat || [...at.values()].some((o) => o.length !== 2 || o.some((v) => !v))) continue;
    for (const t of tees) if (s.tees ? s.tees.includes(t.name) : !own.has(t.name)) t.holes = (t.holes || []).map((h, i) => { const o = at.get(i); return { ...h, ...(o ? { par: o[f] } : {}), byCat: { ...(h.byCat || {}), F: { ...(h.byCat?.F || {}), par: o ? o[1 - f] : h.par } } }; }); }
  for (const l of lines) if (!both.has(l)) for (const c of l.two || []) {
    const i = Number(c.hole) - 1, opt = [...new Set(numArr(c.options))].filter(Boolean); if (opt.length < 2 || opt.length > 3) continue;
    if (l.kind === "yards") { const y = tees.find((t) => teeKey(t.name) === teeKey(l.label)); if (y?.holes?.[i] && opt.every((v) => v >= 50 && v <= 800)) y.holes[i] = { ...y.holes[i], yards: opt[0], alt: { ...(y.holes[i].alt || {}), yards: opt } }; continue; }
    const s = l.kind === "par" ? sc[rows.indexOf(l)] : null; if (!s || s.cat || !opt.every((v) => clampPar(v) > 0)) continue;
    for (const t of tees) if ((s.tees ? s.tees.includes(t.name) : !own.has(t.name)) && t.holes?.[i]) t.holes[i] = { ...t.holes[i], par: 0, alt: { ...(t.holes[i].alt || {}), par: opt } };
  }
}

/** The printed rating and slope of two nines played together. null when the card prints none for this pair: it is never made from two nines. */
export function pairRating(tee: any, nines: string[], cat?: string | null): { rating: number; slope: number } | null {
  if (!tee || nines.length !== 2) return null; const k = (l: any[]) => l.map((x) => String(x).trim().toLowerCase()).sort().join("|"), p = (Array.isArray(tee.pairs) ? tee.pairs : []).find((x: any) => Array.isArray(x?.nines) && k(x.nines) === k(nines));
  const v = cat && p?.ratings?.[cat] ? p.ratings[cat] : cat ? null : p; return v && typeof v.rating === "number" && Number.isInteger(v.slope) ? { rating: v.rating, slope: v.slope } : null;
}

/** An 18-column card of a nine-hole course: the back nine is the front nine again (same par and yards on every tee). */
export function sameNineTwice(card: { holes: any[]; tees: Tee[] }): boolean {
  if (card.holes.length !== 18 || !card.tees.length || card.holes.some((h) => h.nine)) return false;
  return card.tees.every((t) => t.holes?.length === 18 && t.holes.slice(0, 9).every((h, i) => { const b = t.holes![i + 9]; return Number(h.yards) > 0 && Number(h.yards) === Number(b.yards) && (h.par || 0) === (b.par || 0); }));
}
/** The nine holes it really has. What belongs to 18 (rating, slope, the second handicap row, the printed total) is kept as `twice`. */
export function foldTwice<C extends { holes: any[]; tees: Tee[] }>(card: C): C {
  const nine = (l: any[]) => l.slice(0, 9).map((h) => ({ ...h })); // (the first loop's own numbers, as they are printed: strokes go by their order)
  return { ...card, holes: nine(card.holes), tees: card.tees.map((t) => { const { rating, slope, ratings, printed, total: _t, ...r } = t, si = (t.holes || []).map((h: any) => Number(h.si) || 0), on = si.length === 18 && si.every((v) => v > 0);
    const whole = Number(rating) >= 50, tw: any = { ...(whole ? { rating, slope } : {}), ...(whole && ratings ? { ratings } : {}), ...(on ? { si } : {}), ...(printed?.tot ? { printed } : {}) };
    return { ...r, ...(whole ? {} : { ...(rating != null ? { rating, slope } : {}), ...(ratings ? { ratings } : {}) }), holes: nine(t.holes || []), ...(Object.keys(tw).length ? { twice: tw } : {}) }; }) };
}
