// Tee categories (men / women / senior ...) — PURE; shared by the SPA, the Worker and the tests.
//
// A scorecard may print more than one row for the SAME tee: a women's par and stroke index on the tee line
// (hole.byCat: { F: { par, si } }) and a rating / slope per category (tee.ratings: { M: {rating, slope}, F: {...} }).
// A golfer's strokes, net score and points come from the row of the tee AND category they play.
//
//   * The tee's own row (hole.par / hole.si, tee.rating / tee.slope) is the base. A category overrides only what the
//     card prints for it; everything else stays the tee's own value. Yardage belongs to the tee, never a category.
//   * A category is offered only when its row DIFFERS from the base (par or SI on some hole, or rating / slope). A
//     card whose rows do not differ offers nothing, so nobody is asked a question that changes nothing.
//   * Nothing is invented: an unknown category is refused (null), never mapped to another row.
//   * The default comes from the tee's own data: a tee marked for a gender (tee.gender) defaults to that category
//     when the card prints its row; otherwise the tee's own row.
export type CatHole = { num: number; par: number; si: number; yards: number; nine?: string };
export type TeeCard = { tee: string; category: string | null; rating: number | null; slope: number | null; holes: CatHole[] };

const LABELS: Record<string, string> = { M: "Men", F: "Women", S: "Senior", J: "Junior" };
export const catLabel = (c: string | null | undefined): string => (c ? LABELS[String(c)] || String(c) : "");
export const cleanCat = (v: any): string | null => { const s = typeof v === "string" ? v.trim().slice(0, 12) : ""; return s ? s : null; };

const hk = (h: any) => `${String(h?.nine || "")}#${Number(h?.num)}`;
const nz = (v: any) => (v == null ? 0 : Number(v) || 0);
const ratingOk = (o: any) => !!o && typeof o.rating === "number" && o.rating >= 25 && o.rating <= 85 && Number.isInteger(o.slope) && o.slope >= 55 && o.slope <= 155;

/** Every category the tee's card prints anything for (a par / SI row, or a rating). */
export function printedCategories(tee: any): string[] {
  const out = new Set<string>();
  for (const h of (Array.isArray(tee?.holes) ? tee.holes : [])) for (const c of Object.keys((h && h.byCat) || {})) if (h.byCat[c] && (h.byCat[c].par != null || h.byCat[c].si != null)) out.add(c);
  if (tee?.ratings && typeof tee.ratings === "object") for (const [c, v] of Object.entries(tee.ratings)) if (ratingOk(v)) out.add(c);
  return [...out].sort();
}

/** What differs between a category's row and the tee's own row. */
export function categoryDiff(tee: any, cat: string): { par: boolean; si: boolean; rating: boolean } {
  let par = false, si = false;
  for (const h of (Array.isArray(tee?.holes) ? tee.holes : [])) {
    const bc = h?.byCat?.[cat]; if (!bc) continue;
    if (bc.par != null && nz(bc.par) !== nz(h.par)) par = true;
    if (bc.si != null && nz(bc.si) !== nz(h.si)) si = true;
  }
  const r = tee?.ratings?.[cat];
  const rating = ratingOk(r) && (r.rating !== (tee?.rating ?? null) || r.slope !== (tee?.slope ?? null));
  return { par, si, rating };
}

/** The categories whose row differs from the tee's own row (empty = nothing to choose). */
export function teeCategories(tee: any): string[] {
  return printedCategories(tee).filter((c) => { const d = categoryDiff(tee, c); return d.par || d.si || d.rating; });
}

/** The choices to offer for a tee: [] when no row differs. `value` "" is the tee's own row. */
export function categoryOptions(tee: any): { value: string; label: string }[] {
  const cats = teeCategories(tee);
  if (!cats.length) return [];
  const g = tee?.gender === "F" ? "F" : "M";
  const base = cats.includes(g) ? "Tee card" : catLabel(g);
  return [{ value: "", label: base }, ...cats.map((c) => ({ value: c, label: catLabel(c) }))];
}

/** The category a golfer on this tee plays unless told otherwise (null = the tee's own row). */
export function defaultCategory(tee: any): string | null {
  const cats = teeCategories(tee);
  return tee?.gender && cats.includes(String(tee.gender)) ? String(tee.gender) : null;
}

/**
 * The card a golfer plays: the named tee's holes with the category's par / SI, the tee's yardage, and the rating /
 * slope of that category. `played` (the round's holes, in play order) selects and orders the holes; a hole the tee
 * does not have, an unknown tee or a category the tee's card does not print returns null. Rating and slope describe
 * the tee's whole layout, so they are returned only when every hole of the tee is played.
 */
export function resolveTeeCard(tees: any[] | null | undefined, teeName: string | null | undefined, category: string | null | undefined, played?: { num: any; nine?: any }[] | null): TeeCard | null {
  const tee = (Array.isArray(tees) ? tees : []).find((t) => t && String(t.name) === String(teeName ?? ""));
  const th: any[] = tee && Array.isArray(tee.holes) ? tee.holes : [];
  if (!tee || !th.length) return null;
  const cat = cleanCat(category);
  if (cat && !printedCategories(tee).includes(cat)) return null;
  const by = new Map(th.map((h) => [hk(h), h]));
  const want = Array.isArray(played) && played.length ? played : th;
  const holes: CatHole[] = [];
  for (const p of want) {
    const h: any = by.get(hk(p)); if (!h) return null;
    const bc = cat ? h.byCat?.[cat] : null;
    const row: CatHole = { num: Number(h.num), par: nz(bc?.par ?? h.par), si: nz(bc?.si ?? h.si), yards: nz(h.yards) };
    if (h.nine) row.nine = String(h.nine);
    holes.push(row);
  }
  const whole = holes.length === th.length;
  const rs = cat && ratingOk(tee.ratings?.[cat]) ? tee.ratings[cat] : (ratingOk(tee) ? tee : null);
  return { tee: String(tee.name), category: cat, rating: whole && rs ? rs.rating : null, slope: whole && rs ? rs.slope : null, holes };
}

/** A round's per-player cards (state.playerCards): the holes THIS golfer is scored on, else the round's own card. */
export function holesFor<T extends { num: number }>(state: { course?: T[]; playerCards?: Record<string, { holes?: any[] }> | null } | null | undefined, pid: string | null | undefined): T[] {
  const course = (state?.course || []) as T[];
  const pc = pid != null ? state?.playerCards?.[pid] : null;
  const hs = pc && Array.isArray(pc.holes) ? pc.holes : null;
  if (!hs || hs.length !== course.length || hs.some((h, i) => Number(h?.num) !== Number(course[i]?.num))) return course;
  return hs as T[];
}

/** "Red tees · Women" for a golfer scored on their own card; "" when they play the round's card. */
export function playerCardLabel(state: { playerCards?: Record<string, { tee?: string; category?: string | null }> | null; teeName?: string | null } | null | undefined, pid: string): string {
  const pc = state?.playerCards?.[pid]; if (!pc) return "";
  return [pc.tee && pc.tee !== (state?.teeName || "") ? `${pc.tee} tees` : null, pc.category ? catLabel(pc.category) : (pc.tee === (state?.teeName || "") ? "Tee card" : null)].filter(Boolean).join(" \u00b7 ");
}
