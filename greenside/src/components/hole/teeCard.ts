// Hole 8 finding (owner report, Ryder Cup: card 343 yds vs map ~409 yds). The Cup's course picker built its
// scorecard from the catalog's top-level `holes`, which is NOT a chosen tee set: the catalog upsert overwrites it
// with whichever tee the most recent everyday round at that course selected (often a forward tee). The Cup
// never chose a tee. This resolves the card from an explicit tee set — the catalog's default tee when it has
// tee sets, else the longest tee (the one closest to the mapped hole line, which starts at the back tee) — and
// records the tee name so the hole view can say which tee the card yardage belongs to. Par/SI are taken from
// the tee's holes when present (they are shared across tees), never re-derived.
// P3 follow-up: tracing the catalog showed `default_tee` was ALSO overwritten by every round's upsert (with that
// golfer's selected tee), so "default tee" did not escape the root cause. Fixed at the source (CourseCatalog
// upsert: a round never rewrites an existing card; a differing card becomes a reviewable candidate), and the Cup
// no longer uses this helper — the commissioner picks course, layout and tee in the shared CoursePicker.
export interface CatalogCourse { holes?: any[]; tees?: { name: string; total?: number; holes?: any[] }[] | null; defaultTee?: string | null; }
export interface TeeCard { holes: { num: number; par: number; yards: number; si: number }[]; teeName: string | null; }

export function cardFromCatalog(d: CatalogCourse): TeeCard {
  const base = (d.holes || []).filter((h: any) => h.num >= 1 && h.num <= 18).map((h: any) => ({ num: h.num, par: h.par, yards: h.yards, si: h.si }));
  const tees = (d.tees || []).filter((t) => t && Array.isArray(t.holes) && t.holes.length);
  if (!tees.length) return { holes: base, teeName: null };
  // A nine-based catalog repeats hole numbers per nine; a tee can't be mapped by number there — leave as is.
  if (new Set(base.map((h) => h.num)).size !== base.length) return { holes: base, teeName: null };
  const sum = (t: any) => (t.holes || []).reduce((s: number, h: any) => s + (Number(h.yards) || 0), 0);
  const tee = tees.find((t) => t.name === d.defaultTee) || [...tees].sort((a, b) => sum(b) - sum(a))[0];
  const byNum = new Map<number, any>((tee.holes || []).map((h: any) => [Number(h.num), h]));
  // Keep the base card's hole identity/order (num/par/SI); take yardage from the chosen tee set.
  const holes = base.length
    ? base.map((h) => { const t = byNum.get(h.num); return { num: h.num, par: t?.par ?? h.par, si: t?.si ?? h.si, yards: Number(t?.yards) > 0 ? Number(t.yards) : h.yards }; })
    : (tee.holes || []).filter((h: any) => h.num >= 1 && h.num <= 18).map((h: any) => ({ num: h.num, par: h.par, yards: h.yards, si: h.si }));
  return { holes, teeName: tee.name || null };
}
