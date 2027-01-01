// Build Course: the holes of the scorecard that the map does not number, placed on its greens and tees (courseSolver.ts) and handed to the administrator's
// draft as proposals. A hole that is in the draft already (published, drawn or accepted by a person) is an anchor: it is never moved, and its green is never
// given to another hole. Pure. A proposal is not a map: a person accepts it, and only then can it be published (worker/CourseCatalog.ts).
import { geoYards, type LL } from "./holeAssoc.ts";
import { askFirst, FIT_MAX, FIT_SURE, MARGIN_SURE, settle, solving, type Round, type SolveHole, type SolveLine, type SolveShape } from "./courseSolver.ts";

/** Greens and tees found on the public aerial photograph of a course the map does not have (tools/courses/aerial_net.py, src/courses/ground/<state>.json). */
export type AerialGround = { year?: number; greens: LL[]; tees: LL[]; fairways?: LL[][] };
export type BuildGround = { /** the course's own outline on OpenStreetMap ("w123") */ id?: string | null; year?: number; greens: SolveShape[]; tees: SolveShape[]; fairways: LL[][]; lines: SolveLine[]; house: LL | null };
export type BuildHole = { ref: number; tee?: LL | null; greenC?: LL | null; line: LL[]; prop?: unknown };
export type Placed = { ref: number; tee: LL; greenC: LL; line: LL[]; prop: { sure: boolean; why: string[]; other?: { line: LL[]; yards: number | null } } };
export type BuildResult = { placed: Placed[]; /** card holes no green and tee fit */ open: number[]; reason?: "no-yards" | "no-greens" | "no-fit"; answers?: Answers };
/** What the search leaves open, kept while an administrator answers: every "Looks right" rules out the rounds that say otherwise, and the other holes gain by it. */
export type Answers = { card: number[]; rounds: Round[]; fit: number; known: Map<number, string> };
/** The hole to ask about first: the one whose answer settles most of the others. `open`: the holes still to be checked. */
export function askNext(a: Answers | null | undefined, open: number[]): number | null {
  if (!open.length) return null; if (!a) return open[0]; const { left, margin } = settle(a.rounds, a.known); if (!left.length) return open[0];
  const i = askFirst(left, a.known); return i >= 0 && open.includes(a.card[i]) ? a.card[i] : open.reduce((m, n) => ((margin[a.card.indexOf(n)] ?? 0) < (margin[a.card.indexOf(m)] ?? 0) ? n : m));
}
/** A person confirmed the proposed place of hole `ref`. Answers with the holes that are certain now, and never with one whose green is only from the photograph. */
export function confirmed(a: Answers, ref: number): number[] {
  const i = a.card.indexOf(ref), g = a.rounds[0]?.greens[i]; if (i < 0 || !g) return []; a.known.set(i, g); const { left, margin } = settle(a.rounds, a.known);
  // The search does not keep every round there is. When none of those left says otherwise about a hole, that alone proves nothing: it needs a lead of its own from the start.
  // (123 courses with their clubs' cards, 10.2 answers each when every open hole is looked at: with this rule 6.3; without it 4.7, and wrong holes called certain on 5 courses, not 2)
  const first = settle(a.rounds, new Map()).margin, clear = (k: number) => margin[k] >= MARGIN_SURE && (left.some((r) => r.greens[k] !== left[0].greens[k]) || first[k] >= MARGIN_SURE / 2);
  return a.fit > FIT_SURE || !left.length ? [] : a.card.filter((_, k) => !a.known.has(k) && clear(k) && left[0].greens[k] && !left[0].greens[k]!.startsWith("air:"));
}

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
  // a green a person marked, with no tee yet: which green the hole has is settled, and it stays where the person put it
  const mine = new Map(draft.filter((h) => h.greenC && !h.prop && !teeOf(h) && h.ref !== o.at?.ref && want.includes(h.ref)).map((h) => [h.ref, h.greenC!])); for (const [ref, p] of mine) fix[ref] = green(p, ref);
  if (o.at) fix[o.at.ref] = green(o.at.green, o.at.ref);
  if (greens.length < Math.max(want.length, card.length * 0.6)) return { placed: [], open: want, reason: "no-greens" };
  const r = yield* solving({ greens, tees, fairways: g.fairways, lines: g.lines, house: g.house, card }, undefined, { fix }); if (!r.ok || r.fit > FIT_MAX) return { placed: [], open: want, reason: "no-fit" };
  const got = r.holes.filter((h) => want.includes(h.num) && h.green && h.line.length > 1), chosen = (n: number) => n === o.at?.ref;
  return { answers: { card: card.map((c) => c.num), rounds: r.rounds, fit: r.fit, known: new Map() }, placed: got.map((h) => ({ ref: h.num, tee: h.line[0], greenC: mine.get(h.num) || h.line[h.line.length - 1], line: mine.has(h.num) ? [...h.line.slice(0, -1), mine.get(h.num)!] : h.line, prop: { sure: h.sure && !chosen(h.num) && !h.green!.startsWith("air:"), why: h.green!.startsWith("air:") ? [`Its green is from the aerial photograph${g.year ? ` of ${g.year}` : ""}, not from the map.`, ...h.why] : h.why, ...(h.other && h.other.line.length > 1 && h.other.green !== h.green ? { other: { line: h.other.line, yards: h.other.yards } } : {}) } })), open: want.filter((n) => !got.some((h) => h.num === n)) };
}
