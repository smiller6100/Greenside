// P11 — authoritative scorecard validation (pure). Used by the admin correction routes (full replacement, partial
// correction, verification) and by competition creation. It never repairs: it reports, so an admin fixes the source.
//
// Rules (unknown is null, never 0):
//   holes      1..36 physical holes, integer numbers >= 1, unique per nine; the card-level row mirrors the default tee.
//   tees       unique non-empty names; each tee covers EXACTLY the card's holes (same nine+number set).
//   par        integer 3..6 on every hole of every tee (required for a verifiable card).
//   SI         every tee row a permutation: 1..N for N <= 18; for 27/36-hole cards (nines) distinct within each nine
//              and in 1..18. Values are never copied between tees.
//   yards      integer 50..800 (a par 3 from 30), or null (unknown). 0 is rejected: unknown must be stated as unknown.
//   total      a printed tee total must equal the hole sum when every hole yardage is known.
//   rating     25..85 with slope 55..155, both or neither; optional per-category ratings {M:{rating,slope},F:{...}}.
//   printed    tee.printed {out,in,tot} keeps the card's PRINTED totals exactly as printed (never recomputed, never
//              "fixed"). A difference from the hole sum is reported by printedTotalNotes, not refused: the source is kept.
//   category   a hole may carry per-category par / SI on the SAME tee (byCat: {F:{par,si}}). Each category row is
//              validated on its own (par 3..6, SI permutation). A rating category never implies a par or SI row, and a card
//              that prints only a women's handicap row has no women's par: each kind is whole or not there at all.
//   alt        hole.alt {par:[4,5], yards:[502,613]}: both printed values. An empty par beside alt.par is "par-choice":
//              the card is stored as it is printed, and that tee cannot be verified until someone says which is played.
//   pairs      tee.pairs [{nines:[a,b], rating, slope, ratings?}]: the 18-hole rating of two of the card's nines.
//   twice      tee.twice {rating, slope, ratings?, si?, printed?}: a nine-hole course printed as 18. Its rating is for 18
//              holes; a nine-hole tee never carries a rating of 50 or more as its own.
export type CardIssue = { code: string; tee?: string; hole?: number; nine?: string | null; detail?: string };
type H = { num: any; nine?: any; par?: any; si?: any; yards?: any };

const hk = (h: H) => `${String(h.nine || "")}#${Number(h.num)}`;
const isInt = (v: any) => typeof v === "number" && Number.isInteger(v);

/** SI row check for one set of holes. Empty when valid. */
export function siRowIssues(holes: H[], requireAll: boolean): CardIssue[] {
  const out: CardIssue[] = [];
  const n = holes.length;
  const known = holes.filter((h) => h.si != null && Number(h.si) !== 0);
  if (requireAll && known.length !== n) out.push({ code: "si-missing", detail: `${n - known.length} of ${n}` });
  if (!known.length) return out;
  const nines = new Set(holes.map((h) => String(h.nine || "")));
  const groups: H[][] = n > 18 && nines.size > 1 ? [...nines].map((x) => holes.filter((h) => String(h.nine || "") === x)) : [holes];
  for (const g of groups) {
    // A nine played from an 18-hole card keeps that card's indexes (e.g. 2, 4, ... 18 on the back): any distinct
    // values 1..18 are valid; strokes go by their rank among the holes played (src/lib/golf.ts strokesOn).
    const max = 18;
    const vals = g.filter((h) => h.si != null && Number(h.si) !== 0).map((h) => Number(h.si));
    if (vals.some((v) => !Number.isInteger(v) || v < 1 || v > max)) out.push({ code: "si-range", nine: g[0]?.nine ?? null });
    if (new Set(vals).size !== vals.length) out.push({ code: "si-duplicate", nine: g[0]?.nine ?? null });
  }
  return out;
}

const altOk = (l: any, lo: number, hi: number) => l == null || (Array.isArray(l) && l.length >= 2 && l.length <= 3 && new Set(l).size === l.length && l.every((v) => isInt(v) && v >= lo && v <= hi));
function ratingIssues(o: any, tee: string, cat?: string): CardIssue[] {
  const r = o?.rating, s = o?.slope;
  if (r == null && s == null) return [];
  const out: CardIssue[] = [];
  if ((r == null) !== (s == null)) out.push({ code: "rating-slope-pair", tee, detail: cat });
  if (r != null && !(typeof r === "number" && r >= 25 && r <= 85)) out.push({ code: "rating-range", tee, detail: cat });
  if (s != null && !(isInt(s) && s >= 55 && s <= 155)) out.push({ code: "slope-range", tee, detail: cat });
  return out;
}

/**
 * Full validation. `complete` (default true) requires par and SI on every hole of every tee — the standard for a
 * replacement and for marking a card verified. Returns issues; an empty list means the card is authoritative-grade.
 */
export function validateCard(card: { holes: H[]; tees: any[] | null; defaultTee?: string | null }, opts: { complete?: boolean } = {}): CardIssue[] {
  const complete = opts.complete !== false;
  const out: CardIssue[] = [];
  const holes = Array.isArray(card?.holes) ? card.holes : [];
  if (!holes.length || holes.length > 36) out.push({ code: "hole-count", detail: String(holes.length) });
  const seen = new Set<string>();
  for (const h of holes) {
    if (!isInt(h?.num) || h.num < 1) out.push({ code: "hole-number", detail: String(h?.num) });
    else if (seen.has(hk(h))) out.push({ code: "hole-number-duplicate", hole: h.num, nine: h.nine ?? null });
    seen.add(hk(h));
  }
  const tees = Array.isArray(card?.tees) ? card.tees : [];
  if (!tees.length) out.push({ code: "no-tees" });
  const names = new Set<string>();
  for (const t of tees) {
    const name = String(t?.name || "").trim();
    if (!name) { out.push({ code: "tee-name" }); continue; }
    if (names.has(name)) out.push({ code: "tee-name-duplicate", tee: name });
    names.add(name);
    const th: H[] = Array.isArray(t.holes) ? t.holes : [];
    const tk = th.map(hk);
    if (th.length !== holes.length || new Set(tk).size !== tk.length || tk.some((k) => !seen.has(k))) { out.push({ code: "tee-holes-mismatch", tee: name }); continue; }
    for (const h of th) {
      const a = (h as any).alt; if (a != null && (typeof a !== "object" || !altOk(a.par, 3, 6) || !altOk(a.yards, 50, 800) || (h.par && a.par && !a.par.includes(h.par)))) out.push({ code: "alt-shape", tee: name, hole: h.num, nine: h.nine ?? null });
      if (h.par == null || Number(h.par) === 0) { if (complete) out.push({ code: a?.par?.length > 1 ? "par-choice" : "par-missing", tee: name, hole: h.num, nine: h.nine ?? null, ...(a?.par?.length > 1 ? { detail: a.par.join(" or ") } : {}) }); }
      else if (!isInt(h.par) || h.par < 3 || h.par > 6) out.push({ code: "par-invalid", tee: name, hole: h.num, nine: h.nine ?? null });
      if (h.yards != null) {
        if (h.yards === 0) out.push({ code: "yards-zero", tee: name, hole: h.num, detail: "use null for unknown" });
        else if (!isInt(h.yards) || h.yards < (Number(h.par) === 3 ? 30 : 50) || h.yards > 800) out.push({ code: "yards-invalid", tee: name, hole: h.num });
      }
    }
    for (const i of siRowIssues(th, complete)) out.push({ ...i, tee: name });
    const ys = th.map((h) => h.yards);
    if (t.total != null && ys.every((y) => isInt(y) && y > 0)) {
      const sum = ys.reduce((a: number, y: number) => a + y, 0);
      if (Number(t.total) !== sum) out.push({ code: "total-mismatch", tee: name, detail: `printed ${t.total}, holes ${sum}` });
    }
    // Per-category rows on one tee (e.g. women's par/SI printed on the same tee line).
    const cats = new Set<string>(); for (const h of th) for (const c of Object.keys((h as any).byCat || {})) cats.add(c);
    for (const c of cats) {
      const row = th.map((h: any) => ({ num: h.num, nine: h.nine, par: h.byCat?.[c]?.par ?? null, si: h.byCat?.[c]?.si ?? null }));
      const any = (f: "par" | "si") => row.some((h: any) => h[f] != null);
      if (any("par")) for (const h of row) { if (h.par == null) { if (complete) out.push({ code: "par-missing", tee: name, hole: h.num, detail: `category ${c}` }); } else if (!isInt(h.par) || h.par < 3 || h.par > 6) out.push({ code: "par-invalid", tee: name, hole: h.num, detail: `category ${c}` }); }
      if (any("si")) for (const i of siRowIssues(row, complete)) out.push({ ...i, tee: name, detail: `category ${c}` });
    }
    if (t.printed != null && (typeof t.printed !== "object" || Object.values(t.printed).some((v) => v != null && !isInt(v)))) out.push({ code: "printed-shape", tee: name });
    out.push(...ratingIssues(t, name));
    if (t.ratings != null) {
      if (typeof t.ratings !== "object") out.push({ code: "ratings-shape", tee: name });
      else for (const [cat, v] of Object.entries(t.ratings)) {
        if (!["M", "F"].includes(cat)) out.push({ code: "ratings-category", tee: name, detail: cat });
        else out.push(...ratingIssues(v, name, cat));
      }
    }
    if (holes.length === 9 && Number(t.rating) >= 50) out.push({ code: "rating-holes", tee: name, detail: "an 18-hole rating on nine holes" });
    if (t.pairs != null) {
      const nines = new Set(holes.map((h) => String(h.nine || "")).filter(Boolean)), seenP = new Set<string>();
      for (const p of Array.isArray(t.pairs) ? t.pairs : [null]) {
        const k = Array.isArray(p?.nines) ? [...p.nines].map(String).sort().join("|") : "";
        if (!k || p.nines.length !== 2 || p.nines[0] === p.nines[1] || p.nines.some((x: any) => !nines.has(String(x))) || seenP.has(k)) { out.push({ code: "pair-shape", tee: name, detail: k }); continue; }
        seenP.add(k); out.push(...ratingIssues(p, name, k)); if (p.ratings != null) for (const [cat, v] of Object.entries(p.ratings)) out.push(...ratingIssues(v, name, `${k} ${cat}`));
      }
    }
    if (t.twice != null) {
      const w = t.twice; if (typeof w !== "object" || holes.length !== 9 || (w.rating != null && Number(w.rating) < 50)) out.push({ code: "twice-shape", tee: name });
      else { out.push(...ratingIssues(w, name, "18 holes")); if (w.ratings != null) for (const [cat, v] of Object.entries(w.ratings)) out.push(...ratingIssues(v, name, `18 holes ${cat}`)); if (w.si != null && (!Array.isArray(w.si) || w.si.length !== 18 || new Set(w.si).size !== 18 || w.si.some((v: any) => !isInt(v) || v < 1 || v > 18))) out.push({ code: "twice-shape", tee: name, detail: "si" }); }
    }
    if (t.gender != null && !["M", "F"].includes(t.gender)) out.push({ code: "tee-gender", tee: name });
  }
  // The card-level row mirrors the default tee's par and SI (what a round without a tee choice uses).
  const dt = tees.find((t) => t?.name === card?.defaultTee);
  if (tees.length && !dt) out.push({ code: "default-tee-invalid", detail: String(card?.defaultTee) });
  if (dt && Array.isArray(dt.holes)) for (const h of holes) {
    const m = dt.holes.find((x: H) => hk(x) === hk(h));
    if (m && (Number(m.par || 0) !== Number(h.par || 0) || Number(m.si || 0) !== Number(h.si || 0))) out.push({ code: "card-row-mismatch", hole: h.num, nine: h.nine ?? null, detail: "card row differs from the default tee" });
  }
  if (!tees.length) for (const i of siRowIssues(holes, complete)) out.push(i);
  return out;
}

/** True when a card can be used where net scoring / handicap strokes are needed: par and SI on every hole. */
export function competitionIssues(card: { holes: H[]; tees?: any[] | null; teeName?: string | null }): CardIssue[] {
  const t = (card.tees || []).find((x: any) => x?.name === card.teeName);
  const row: H[] = t && Array.isArray(t.holes) && t.holes.length ? t.holes : card.holes || [];
  const out: CardIssue[] = [];
  if (!row.length) return [{ code: "no-holes" }];
  for (const h of row) if (!isInt(Number(h.par)) || Number(h.par) < 3 || Number(h.par) > 6) out.push({ code: "par-missing", hole: Number(h.num) });
  out.push(...siRowIssues(row, true));
  return out;
}

/** Printed totals that differ from the holes' sum (the printed value is kept; the course should confirm which is right). */
export { printedTotalNotes } from "../src/lib/courseSetup.ts";
