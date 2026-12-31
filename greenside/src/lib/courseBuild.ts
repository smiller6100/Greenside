// Build Course: the holes of the scorecard that the map does not number, placed on its greens and tees (courseSolver.ts) and handed to the administrator's
// draft as proposals. A hole that is in the draft already (published, drawn or accepted by a person) is an anchor: it is never moved, and its green is never
// given to another hole. Pure. A proposal is not a map: a person accepts it, and only then can it be published (worker/CourseCatalog.ts).
import { geoYards, type LL } from "./holeAssoc.ts";
import { FIT_MAX, solving, type SolveHole, type SolveLine, type SolveShape } from "./courseSolver.ts";

/** Greens and tees found on the public aerial photograph of a course the map does not have (tools/courses/aerial_net.py, src/courses/ground/<state>.json). */
export type AerialGround = { year?: number; greens: LL[]; tees: LL[]; fairways?: LL[][] };
export type BuildGround = { /** the course's own outline on OpenStreetMap ("w123") */ id?: string | null; year?: number; greens: SolveShape[]; tees: SolveShape[]; fairways: LL[][]; lines: SolveLine[]; house: LL | null };
export type BuildHole = { ref: number; tee?: LL | null; greenC?: LL | null; line: LL[]; prop?: unknown };
export type Placed = { ref: number; tee: LL; greenC: LL; line: LL[]; prop: { sure: boolean; why: string[]; other?: { line: LL[]; yards: number | null } } };
export type BuildResult = { placed: Placed[]; /** card holes no green and tee fit */ open: number[]; reason?: "no-yards" | "no-greens" | "no-fit" };

/** What the photograph shows and the map lacks. The map's own shapes always win: nothing is added beside one of them. */
export const withAerial = (g: BuildGround, a: AerialGround | null | undefined): BuildGround => { if (!a) return g; const lack = (l: LL[], have: { c: LL }[], yd: number, k: string) => l.map((c, i) => ({ id: `air:${k}${i}`, c })).filter((q) => !have.some((h) => geoYards(h.c, q.c) < yd));
  return { ...g, year: a.year, greens: [...g.greens, ...lack(a.greens, g.greens, 28, "g")], tees: [...g.tees, ...lack(a.tees, g.tees, 12, "t")], fairways: g.fairways.length ? g.fairways : a.fairways || [] }; };

const greenOf = (h: BuildHole): LL | null => h.greenC || (h.line.length > 1 ? h.line[h.line.length - 1] : null), teeOf = (h: BuildHole): LL | null => h.tee || h.line[0] || null;

/** `redo`: holes to place again although they are in the draft. `at`: where the green of one of them should be (the administrator chose the other place). */
export function placeHoles(...a: Parameters<typeof placing>): BuildResult { const s = placing(...a); for (;;) { const r = s.next(); if (r.done) return r.value; } }
/** On a screen: the same, letting it be drawn and touched in between. */
export async function placeHolesSoon(...a: Parameters<typeof placing>): Promise<BuildResult> { const s = placing(...a); for (;;) { await new Promise((r) => setTimeout(r)); const r = s.next(); if (r.done) return r.value; } }
function* placing(g: BuildGround, draft: BuildHole[], card: SolveHole[], o: { redo?: number[]; at?: { ref: number; green: LL } } = {}): Generator<void, BuildResult> {
  const redo = new Set([...(o.redo || []), ...(o.at ? [o.at.ref] : [])]), keep = draft.filter((h) => !redo.has(h.ref) && greenOf(h) && teeOf(h)), have = new Set(keep.map((h) => h.ref)), want = card.filter((c) => !have.has(c.num)).map((c) => c.num);
  if (!want.length) return { placed: [], open: [] };
  if (card.length < 9 || card.some((h) => !h.yards.some((y) => y > 40))) return { placed: [], open: want, reason: "no-yards" };
  const greens = [...g.greens], tees = [...g.tees], fix: Record<number, string> = {}, used = new Set<string>();
  const green = (p: LL, ref: number) => { const near = greens.filter((q) => !used.has(q.id)).map((q) => ({ q, d: geoYards(q.c, p) })).sort((a, b) => a.d - b.d)[0]; let id = near && near.d < 28 ? near.q.id : ""; if (!id) { id = `draft${ref}`; greens.push({ id, c: p }); } used.add(id); return id; };
  for (const h of keep) { if (!card.some((c) => c.num === h.ref)) { const p = greenOf(h)!, i = greens.findIndex((q) => geoYards(q.c, p) < 28); if (i >= 0) greens.splice(i, 1); continue; } fix[h.ref] = green(greenOf(h)!, h.ref); const t = teeOf(h)!; if (!tees.some((q) => geoYards(q.c, t) < 15)) tees.push({ id: `drafttee${h.ref}`, c: t }); }
  if (o.at) fix[o.at.ref] = green(o.at.green, o.at.ref);
  if (greens.length < Math.max(want.length, card.length * 0.6)) return { placed: [], open: want, reason: "no-greens" };
  const r = yield* solving({ greens, tees, fairways: g.fairways, lines: g.lines, house: g.house, card }, undefined, { fix }); if (!r.ok || r.fit > FIT_MAX) return { placed: [], open: want, reason: "no-fit" };
  const got = r.holes.filter((h) => want.includes(h.num) && h.green && h.line.length > 1), chosen = (n: number) => n === o.at?.ref;
  return { placed: got.map((h) => ({ ref: h.num, tee: h.line[0], greenC: h.line[h.line.length - 1], line: h.line, prop: { sure: h.sure && !chosen(h.num) && !h.green!.startsWith("air:"), why: h.green!.startsWith("air:") ? [`Its green is from the aerial photograph${g.year ? ` of ${g.year}` : ""}, not from the map.`, ...h.why] : h.why, ...(h.other && h.other.line.length > 1 && h.other.green !== h.green ? { other: { line: h.other.line, yards: h.other.yards } } : {}) } })), open: want.filter((n) => !got.some((h) => h.num === n)) };
}
