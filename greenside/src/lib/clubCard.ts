// A club's own card, written down as the lines it prints (src/courses/*.json), as the card GS2 stores. PURE. Which tees a par or handicap line
// belongs to is decided by cardScope alone, the same rules a scan goes through; nothing here knows any course.
import { applyChoices, applyRows, splitShared, type Line } from "./cardScope.ts";

export type ClubTee = { name: string; yards: string; printed?: any; rating?: number; slope?: number; ratingW?: number; slopeW?: number };
export type ClubLayout = { name: string; lines: (Omit<Line, "values"> & { values?: string })[]; tees: ClubTee[] };
/** One thing a reader could not be certain of: where it stands, and what was read there. */
export type Ask = { layout?: string; tee?: string; row?: string; hole?: number; what: string; read?: string; why?: string };
export type ClubCard = { /** read by software alone (tools/courses/assemble.ts): only what it was certain of is filled in, `ask` is the rest. It is never more than an unfinished draft until a person saves it */ by?: "reader"; certain?: [number, number]; ask?: Ask[]; id: string; name: string; town?: string; url: string; kind?: string; dated?: string; layouts: ClubLayout[]; separate?: boolean; /** one course of several at this facility */ course?: string; /** the same course's id at GolfCourseAPI, so that golfers see one listing and one record */ listing?: string; listings?: Record<string, string>; hold?: string; note?: string; state?: string; lat?: number; lng?: number; batch?: number; /** the group it can be published in (tools/courses/order.py); without one a person opens it */ go?: number; /** read a second time from the club's own picture, by a reader who did not see the first reading, and found equal */ second?: string; map?: string; mapHoles?: number; /** holes whose printed yardages the map's hole of the same number measures, of how many (tools/courses/solve.ts --check) */ fits?: [number, number];
  pairs?: { nines: string[]; tee: string; rating: number; slope: number; ratingW?: number; slopeW?: number }[]; twice?: { si: number[]; tot: Record<string, number> } };
/** What names one prepared course for good: its outline on OpenStreetMap, and the course's own name where one facility has several. */
export const clubKey = (c: ClubCard): string => `${c.id}${c.course ? `:${c.course.toLowerCase().replace(/[^a-z0-9]+/g, "-")}` : ""}`;
const nums = (s: string) => s.trim().split(/\s+/).map(Number);
const rate = (t: { rating?: number; slope?: number; ratingW?: number; slopeW?: number }) => ({ ...(t.rating != null ? { rating: t.rating, slope: t.slope } : {}), ...(t.ratingW != null ? { ratings: { F: { rating: t.ratingW, slope: t.slopeW } } } : {}) });

export function clubCard(c: ClubCard): { card: { holes: any[]; tees: any[]; defaultTee: string }; open: string[] } {
  const parts = c.layouts.map((l) => {
    const n = nums(l.tees[0].yards).length, lines = l.lines.map((x) => ({ ...x, ...(x.values ? { values: nums(x.values) } : {}) })) as Line[];
    const all = splitShared(l.tees.map((t) => { const y = nums(t.yards); return { name: t.name, src: t, holes: Array.from({ length: n }, (_, i) => ({ num: i + 1, ...(l.name ? { nine: l.name } : {}), par: 0, si: 0, yards: y[i] || 0 })) }; }), lines);
    const open = applyRows(all, lines); applyChoices(all, lines); return { all, open };
  });
  // a tee that one of the nines does not print is no tee of the club's rounds: it is left out, and said
  const names = [...new Set(parts.flatMap((p) => p.all.map((t) => t.name)))], lacks = names.map((n) => ({ n, l: c.layouts.filter((_, i) => !parts[i].all.some((t) => t.name === n)).map((l) => l.name) })).filter((x) => x.l.length);
  const tees = parts[0].all.filter((t) => !lacks.some((x) => x.n === t.name)).map((t) => {
    const mine = parts.map((p) => p.all.find((x) => x.name === t.name)!), holes = mine.flatMap((x) => x.holes || []).map((h: any) => ({ ...h, par: h.par || null, si: h.si || null, yards: h.yards || null }));
    const total = holes.every((h: any) => h.yards) ? holes.reduce((s: number, h: any) => s + h.yards, 0) : null, base = { name: t.name, holes, ...(total ? { total } : {}), ...(parts.length === 1 && t.src.printed ? { printed: t.src.printed } : {}) };
    if (c.twice) return { ...base, twice: { ...rate(t.src), si: c.twice.si, ...(c.twice.tot[t.name] ? { printed: { tot: c.twice.tot[t.name] } } : {}) } };
    const pairs = (c.pairs || []).filter((p) => p.tee === t.name).map((p) => ({ nines: p.nines, ...rate(p) }));
    return { ...base, ...rate(t.src), ...(pairs.length ? { pairs } : {}) };
  });
  // the card opens on the middle tee that has everything
  const len = [...tees].sort((a: any, b: any) => (b.total || 0) - (a.total || 0)), whole = len.filter((t) => t.holes.every((h: any) => h.par && h.si && h.yards)), from = whole.length ? whole : len, def = from[Math.floor((from.length - 1) / 2)];
  return { card: { holes: def.holes.map(({ byCat: _b, ...h }: any) => ({ ...h })), tees, defaultTee: def.name }, open: [...parts.flatMap((p) => p.open), ...lacks.map((x) => `No ${x.n} tee is printed for ${x.l.join(" and ")}: left out.`)] };
}
/** One facility with courses of its own ("White Birch", "Blue Spruce"): each is a course, chosen on its own. */
export const clubCourses = (c: ClubCard): ClubCard[] => (c.separate ? c.layouts.map((l) => ({ ...c, name: `${c.name} \u2014 ${l.name}`, course: l.name, separate: undefined, listing: c.listings?.[l.name], layouts: [{ ...l, name: "" }], ...(c.ask ? { ask: c.ask.filter((a) => !a.layout || a.layout === l.name).map(({ layout: _l, ...a }) => a) } : {}) })) : [c]);
