#!/usr/bin/env node
// Which of the map's holes is which hole of the club's card, where the map has enough holes and only their numbers leave it open: two holes 7 because the
// club has three nines or a second course, a line without a number, a hole drawn twice. Offline; writes nothing to GS2, and never makes up a hole: every
// answer is a line that is drawn in OpenStreetMap, kept under the number it has there.
//
//   node --experimental-strip-types tools/courses/layouts.ts <area> <cards.json,more.json> --out answers.json     every course with a card
//   node --experimental-strip-types tools/courses/layouts.ts <area> <cards.json,more.json> --test                 how often it is right, on real cards and maps
//
// One hole number after the other (1, 2, 3 ..), each layout takes one of the lines with that number. What a choice costs: how far the line's length lies
// outside what the card prints for that hole, and the walk from the green before. The cheapest whole way through is found exactly (not by search), and for
// every number the cheapest way with another choice there: the difference is the margin. "whole" needs every hole of every layout, each with a margin of SURE
// or the only line there is, and lengths that fit the card. Anything else says which holes are open.
// --test takes courses whose 18 holes are all drawn and numbered, and asks of the numbers what a club of two nines asks (10 is called 1, 11 is 2 ..), or
// takes some numbers away. Nobody chose SURE on these: it is the solver's own MARGIN_SURE.
import { gunzipSync } from "node:zlib"; import { readFileSync, writeFileSync } from "node:fs"; import { join } from "node:path";
import { geoYards, parseHoleRef, type LL } from "../../src/lib/holeAssoc.ts"; import { MARGIN_SURE, SOLVE } from "../../src/lib/courseSolver.ts"; import { clubCard, clubCourses } from "../../src/lib/clubCard.ts"; import { validateCard } from "../../worker/cardValidate.ts";

export type Line = { id: string; num: number | null; /** the club's own word for the layout, when the map has it */ says: string | null; /** every word its tags have for it */ words?: string; line: LL[] };
export type Hole = { num: number; par: number | null; yards: number[] };
export type Layout = { name: string; holes: Hole[] };
export type Answer = { verdict: "whole" | "open" | "short"; holes: { layout: number; num: number; lines: string[]; yards: number; off: number; margin: number | null }[]; open: string[]; cost: number };
const len = (l: LL[]) => l.slice(1).reduce((s, p, i) => s + geoYards(l[i], p), 0), OFF = 3.2, NONE = 1.5;
const walk = (y: number) => { const W = SOLVE.WALK as [number, number][]; if (y <= W[0][0]) return W[0][1]; for (let i = 1; i < W.length; i++) if (y <= W[i][0]) return W[i - 1][1] + ((W[i][1] - W[i - 1][1]) * (y - W[i - 1][0])) / (W[i][0] - W[i - 1][0]); return W[W.length - 1][1] + (y - W[W.length - 1][0]) / 250; };
/** A hole drawn twice (a second tee, a second green side by side) is one place: lines of one number that end together. */
type Spot = { lines: Line[]; /** the layouts of this card that the map's own words name here */ of?: Set<number>; num: number | null; yards: number[]; tee: LL; green: LL };
function spots(lines: Line[]): Spot[] {
  const out: Spot[] = [];
  for (const l of [...lines].sort((a, b) => len(b.line) - len(a.line))) { const g = l.line[l.line.length - 1], at = out.find((s) => s.num === l.num && geoYards(s.green, g) < 35); if (at) { at.lines.push(l); at.yards.push(len(l.line)); } else out.push({ lines: [l], num: l.num, yards: [len(l.line)], tee: l.line[0], green: g }); }
  return out;
}
/** How badly a drawn length fits what the card prints for the hole, in the solver's units: nothing between the shortest and the longest set. */
const fit = (s: Spot, h: Hole) => { const lo = Math.min(...h.yards), hi = Math.max(...h.yards); return Math.min(...s.yards.map((y) => { const over = y > hi ? y - hi : y < lo ? lo - y : 0; return ((over / (SOLVE.SIG0 + SOLVE.SIGP * y)) ** 2) / 2 + 0.15 * Math.min(4, Math.abs(y - hi) / (SOLVE.SIG0 + SOLVE.SIGP * y)); })); };

// What the map itself calls a hole's course ("The Bear #18", "Red 9"). Measured on 16 clubs whose holes say it, before it was used: of 339 holes the lengths and walks
// were sure of, 333 had that very name, and the six others belong to clubs where the map's numbers or nines are in doubt. So a name settles what lengths leave open,
// and a hole that says another course's name is not taken for this one. Only where the map names half of a layout's holes: one hole may be called after a bear.
const PLAIN = new Set(["golf", "course", "club", "country", "the", "and", "hole", "holes", "nine", "nines", "links", "resort", "municipal", "park", "tee", "tees", "par"]), NAMED = 12;
const tokens = (t: string) => new Set((t.toLowerCase().match(/[a-z]+/g) || []).filter((w) => w.length > 2 && !PLAIN.has(w)));
function nameSpots(all: Spot[], layouts: Layout[], course: string): boolean[] {
  const own = layouts.map((l) => tokens(layouts.length > 1 ? l.name : `${course} ${l.name}`)), mine = own.map((t, j) => [...t].filter((w) => !own.some((o, k) => k !== j && o.has(w))));
  for (const s of all) { const w = tokens(s.lines.map((l) => l.words || "").join(" ")); s.of = new Set(mine.flatMap((m, j) => (m.some((x) => w.has(x)) ? [j] : []))); }
  return layouts.map((l, j) => new Set(all.filter((s) => s.of!.has(j) && s.num).map((s) => s.num)).size * 2 >= l.holes.length);
}

export function matchLayouts(given: Line[], layouts: Layout[], course = ""): Answer {
  const all = spots(given), named = nameSpots(all, layouts, course), strange = (s: Spot, j: number) => !s.of!.has(j) && (named[j] || [...s.of!].some((k) => named[k])), free = all.filter((s) => s.num == null), top = Math.max(...layouts.map((l) => l.holes.length)), run = (shift: number[]) => {
    // the choices at every number: one spot for each layout that has this hole, no spot twice
    const stages = Array.from({ length: top }, (_, i) => { const who = layouts.map((l, j) => ({ j, h: l.holes[i] })).filter((x) => x.h), pool = who.map((x) => { const own = all.filter((s) => s.num === x.h.num + shift[x.j]); return own.length < who.length ? [...own, ...free] : own; });
      const out: { pick: (Spot | null)[]; cost: number }[] = []; const go = (n: number, pick: (Spot | null)[], cost: number) => { if (n === who.length) { const p: (Spot | null)[] = layouts.map(() => null); who.forEach((x, k) => { p[x.j] = pick[k]; }); out.push({ pick: p, cost }); return; }
        for (const s of pool[n]) if (!pick.includes(s)) go(n + 1, [...pick, s], cost + fit(s, who[n].h) + (s.num == null ? NONE : 0) + (strange(s, who[n].j) ? NAMED : 0)); if (pool[n].length < who.length) go(n + 1, [...pick, null], cost + 30); }; go(0, [], 0);
      return out.sort((a, b) => a.cost - b.cost).slice(0, 400); });
    const step = (a: (Spot | null)[], b: (Spot | null)[]) => layouts.reduce((t, _, j) => t + (a[j] && b[j] ? walk(geoYards(a[j]!.green, b[j]!.tee)) * 1 : 0) + (a[j] && b[j] && a[j] === b[j] ? 60 : 0), 0);
    const F: number[][] = [], P: number[][] = []; stages.forEach((st, i) => { F[i] = []; P[i] = []; st.forEach((c, k) => { let best = i ? Infinity : 0, from = -1; if (i) stages[i - 1].forEach((q, m) => { const v = F[i - 1][m] + step(q.pick, c.pick); if (v < best) { best = v; from = m; } }); F[i][k] = best + c.cost; P[i][k] = from; }); });
    const B: number[][] = []; for (let i = stages.length - 1; i >= 0; i--) B[i] = stages[i].map((c) => (i === stages.length - 1 ? 0 : Math.min(...stages[i + 1].map((q, m) => B[i + 1][m] + q.cost + step(c.pick, q.pick)))));
    const last = F[top - 1], cost = Math.min(...last); let k = last.indexOf(cost); const way: number[] = []; for (let i = top - 1; i >= 0; i--) { way[i] = k; k = P[i][k]; }
    const margin = way.map((w, i) => stages[i].reduce((m, c, q) => (q === w ? m : Math.min(m, F[i][q] + B[i][q] - cost)), Infinity));
    // the margin of one layout's own hole: the cheapest whole way in which that layout has another line there
    const own = way.map((w, i) => layouts.map((_, j) => stages[i].reduce((m, c, q) => (c.pick[j] === stages[i][w].pick[j] ? m : Math.min(m, F[i][q] + B[i][q] - cost)), Infinity)));
    return { cost, pick: way.map((w, i) => stages[i][w].pick), margin, own }; };
  // nines and courses that each start at 1, or one row of numbers through all of them (1-9, 10-18, 19-27)
  let at = 0; const running = layouts.map((l) => { const s = at; at += l.holes.length; return s; }), tries = [layouts.map(() => 0), ...(layouts.length > 1 && all.some((s) => (s.num || 0) > top) ? [running] : [])].map(run).sort((a, b) => a.cost - b.cost), r = tries[0];
  const holes: Answer["holes"] = [], open: string[] = []; let missing = 0; const used = new Set<Spot>();
  layouts.forEach((l, j) => l.holes.forEach((h, i) => { const s = r.pick[i]?.[j], name = `${l.name ? l.name + " " : ""}${h.num}`; if (!s) { missing++; open.push(name); return; } const again = used.has(s); used.add(s); const lo = Math.min(...h.yards), hi = Math.max(...h.yards), y = s.yards.slice().sort((a, b) => (a > hi ? a - hi : a < lo ? lo - a : 0) - (b > hi ? b - hi : b < lo ? lo - b : 0))[0], off = y > hi ? y - hi : y < lo ? y - lo : 0, m = r.own[i][j];
    holes.push({ layout: j, num: h.num, lines: s.lines.map((x) => x.id), yards: Math.round(y), off: Math.round(off), margin: Number.isFinite(m) ? Math.round(m * 10) / 10 : null }); if (again || m < MARGIN_SURE || fit(s, h) > OFF ** 2 || [...s.of!].some((k) => named[k]) && !s.of!.has(j)) open.push(name); }));
  return { verdict: missing ? "short" : open.length ? "open" : "whole", holes, open, cost: Math.round(r.cost * 10) / 10 };
}

const lines = (f: string) => gunzipSync(readFileSync(f)).toString("utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
export function readLines(area: string): Map<string, Line[]> {
  const S = new Map<string, any>(lines(join(area, "shapes.ndjson.gz")).map((x: any) => [x.k, x.e]));
  return new Map(lines(join(area, "ground.ndjson.gz")).map((c: any) => [c.id, c.shapes.flatMap((k: string) => { const e = S.get(k); if (e?.type !== "way" || e.tags?.golf !== "hole") return []; const l = (e.geometry || []).filter(Boolean).map((p: any) => [p.lat, p.lon] as LL); if (l.length < 2) return []; const r = parseHoleRef(e.tags); return [{ id: k, num: r.num, says: r.group || null, words: ["name", "golf:course:name", "golf:course", "course:name", "course", "loop", "ref"].map((t) => e.tags[t] || "").join(" "), line: l }]; })]));
}
export function readLayouts(c: any): Layout[] | null {
  const out = (c.layouts || []).map((l: any) => { const T = (l.tees || []).map((t: any) => String(t.yards || "").split(" ").map(Number)), n = Math.max(0, ...T.map((t: number[]) => t.length)), par = (l.lines || []).find((x: any) => x.kind === "par" && x.values)?.values.split(" ").map(Number) || []; return { name: l.name || "", holes: Array.from({ length: n }, (_, i) => ({ num: i + 1, par: par[i] || null, yards: T.map((t: number[]) => t[i]).filter((y: number) => y > 0) })) }; });
  return out.length && out.every((l: Layout) => [9, 18].includes(l.holes.length) && l.holes.every((h) => h.yards.length)) ? out : null;
}

/** What GS2 itself still asks about this card before it is complete (worker/cardValidate.ts): no handicap or par for a hole, a hole that prints two pars. Empty: nothing. */
export function cardAsks(c: any): string[] {
  try { return [...new Set(clubCourses(c).flatMap((x) => validateCard(clubCard(x).card, { complete: true }).map((i) => i.code)))]; } catch { return ["courses-share-no-tee"]; }
}

if (process.argv[1]?.endsWith("layouts.ts")) {
  const a = process.argv.slice(2), opt = (n: string) => { const i = a.indexOf(n); return i >= 0 ? a[i + 1] : ""; }, L = readLines(a[0]), cards = new Map<string, any>(a[1].split(",").flatMap((f) => JSON.parse(readFileSync(f, "utf8"))).map((c: any) => [`osm_${c.id}`, c]));
  if (a.includes("--test")) {
    const T = { courses: 0, wholeSaid: 0, wholeWrong: 0, holes: 0, right: 0, sure: 0, sureWrong: 0 }, wrong: string[] = [], mode = opt("--test") || "nines"; let seed = 7; const R = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (const [id, c] of cards) { const ly = readLayouts(c), ls = L.get(id) || []; if (!ly || ly.length !== 1 || ly[0].holes.length !== 18 || !c.second || c.hold || ls.length !== 18 || new Set(ls.map((l) => l.num)).size !== 18 || ls.some((l) => !l.num || l.num > 18) || (c.fits && c.fits[0] < c.fits[1])) continue;
      const truth = new Map(ls.map((l) => [l.id, l.num!])), H = ly[0].holes, two = mode === "nines", lay = two ? [{ name: "", holes: H.slice(0, 9) }, { name: "", holes: H.slice(9).map((h) => ({ ...h, num: h.num - 9 })) }] : ly, gone = new Set(two ? [] : [...ls].sort(() => R() - 0.5).slice(0, 4).map((l) => l.id));
      const r = matchLayouts(ls.map((l) => ({ ...l, num: two ? ((l.num! - 1) % 9) + 1 : gone.has(l.id) ? null : l.num })), lay); T.courses++; let bad = 0;
      for (const h of r.holes) { const t = truth.get(h.lines[0]), good = t === h.num + (two ? 9 * h.layout : 0); if (!two && !gone.has(h.lines[0])) continue; T.holes++; if (good) T.right++; else bad++; if (h.margin == null || h.margin >= MARGIN_SURE) { T.sure++; if (!good) T.sureWrong++; } }
      if (r.verdict === "whole") { T.wholeSaid++; if (bad) { T.wholeWrong++; wrong.push(`${id} ${c.name}`); } } }
    console.log(JSON.stringify({ mode, ...T, wrong }));
  } else {
    const out: any[] = []; for (const [id, c] of cards) { const ly = readLayouts(c), ls = L.get(id); if (!ly || !ls?.length) continue; const r = matchLayouts(ls, ly, c.name || ""); out.push({ id, name: c.name, n: ly.map((l) => l.holes.length), drawn: ls.length, ...r, asks: cardAsks(c) }); if (a.includes("--list")) console.log(`${r.verdict.padEnd(6)} ${ly.map((l) => l.holes.length).join("+").padEnd(8)} ${id} ${c.name}${r.open.length ? `: ${r.open.slice(0, 12).join(", ")}` : ""}`); }
    // without a card: the numbers alone say whether nine, eighteen or several nines are all there, or which holes are not
    for (const [id, ls] of L) { if (cards.has(id) && readLayouts(cards.get(id)) || !ls.length) continue; const has = spots(ls).filter((s) => s.num), at = new Map<number, number>(); for (const s of has) at.set(s.num!, (at.get(s.num!) || 0) + 1); const hi = Math.max(0, ...at.keys()), n = hi > 18 ? Math.ceil(hi / 9) * 9 : hi > 9 ? 18 : 9, lacks = Array.from({ length: n }, (_, i) => i + 1).filter((k) => !at.has(k)), even = new Set(at.values()).size === 1;
      out.push({ id, drawn: ls.length, verdict: "no card", drawnWhole: !lacks.length && (even || n === 18 && [...at].every(([k, v]) => v === (k <= 9 ? at.get(1) : at.get(10)))), lacks: lacks.length, open: lacks.slice(0, 9).map(String) }); }
    if (opt("--out")) writeFileSync(opt("--out"), JSON.stringify(out)); const K: Record<string, number> = {}; for (const r of out) K[r.verdict] = (K[r.verdict] || 0) + 1; console.log(JSON.stringify(K));
  }
}
