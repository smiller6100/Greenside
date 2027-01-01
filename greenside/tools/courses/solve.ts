#!/usr/bin/env node
// The course-wide solver (src/lib/courseSolver.ts) on courses taken out of an OpenStreetMap file by osm_extract.py. Offline; writes nothing to GS2.
//
//   node --experimental-strip-types tools/courses/solve.ts <area> --test [--cards cards.json] [--hide lines|some] [--n 60] [--seed 1] [--ids a,b] [--part 1/3]
//        how often it is right. Courses whose holes are all drawn and numbered are taken, the lines (or some of them) are hidden, and the proposal is
//        compared with them. The card is the club's own where --cards has it. Without one it is SIMULATED: the drawn lengths with the differences that
//        real cards show; such a result says how the method behaves, not how a real course will go, and is printed as simulated.
//   node --experimental-strip-types tools/courses/solve.ts <area> <cards.json> --out folder
//        a proposal for every course with a card, one file each
//
//   node --experimental-strip-types tools/courses/solve.ts <area> <cards.json> --check [--part 1/3]
//        does the map number its holes as the card does? The map's numbers are taken away and the card's yardages alone say which line is which hole.
//        --mark a.json,b.json  writes what these answers (--out) say into the cards (`fits`), where an administrator reads it before publishing
//        "agrees", or the holes that lie elsewhere (nines the other way round, a newer card, two numbers exchanged), or "cannot tell"
//
// The cards are a prepared list (src/courses/<state>.json, src/courses/auto/<state>.json), of courses with one layout; --check takes a club of several nines as well.
import { gunzipSync } from "node:zlib"; import { mkdirSync, readFileSync, writeFileSync } from "node:fs"; import { join } from "node:path";
import { prepareGround, solveCourse, type SolveHole, type SolveInput, type SolveLine, type SolveShape } from "../../src/lib/courseSolver.ts";
import { geoYards, type LL } from "../../src/lib/holeAssoc.ts";

const lines = (f: string) => gunzipSync(readFileSync(f)).toString("utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const ring = (e: any): LL[] | null => { const g = (e.type === "way" ? e.geometry : (e.members || []).find((m: any) => m.type === "way" && (m.role || "outer") === "outer")?.geometry) || []; const r = g.filter(Boolean).map((p: any) => [p.lat, p.lon] as LL); return r.length >= 4 ? r : null; };
export const mid = (r: LL[]): LL => { let a = 0, x = 0, y = 0; const o = r[0]; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const p = [r[i][0] - o[0], r[i][1] - o[1]], q = [r[j][0] - o[0], r[j][1] - o[1]], c = p[0] * q[1] - q[0] * p[1]; a += c; x += (p[0] + q[0]) * c; y += (p[1] + q[1]) * c; } return Math.abs(a) < 1e-14 ? [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length] : [o[0] + x / (3 * a), o[1] + y / (3 * a)]; };
export type Drawn = { id: string; name: string; greens: SolveShape[]; tees: SolveShape[]; fairways: LL[][]; lines: SolveLine[]; house: LL | null };
export function loadArea(area: string): Drawn[] {
  const S = new Map<string, any>(lines(join(area, "shapes.ndjson.gz")).map((x: any) => [x.k, x.e]));
  return lines(join(area, "ground.ndjson.gz")).map((c: any) => { const d: Drawn = { id: c.id, name: c.tags.name || "", greens: [], tees: [], fairways: [], lines: [], house: null };
    for (const k of c.shapes) { const e = S.get(k), t = e?.tags || {}, r = e && t.golf ? ring(e) : null;
      if (t.golf === "hole" && e.type === "way") { const l = (e.geometry || []).filter(Boolean).map((p: any) => [p.lat, p.lon] as LL); if (l.length > 1) d.lines.push({ id: k, ref: /^\d{1,2}$/.test(t.ref || "") ? Number(t.ref) : null, line: l }); }
      else if (t.golf === "green") { if (r) d.greens.push({ id: k, c: mid(r), ring: r }); } else if (t.golf === "tee") { if (r) d.tees.push({ id: k, c: mid(r), ring: r }); else if (e.type === "node") d.tees.push({ id: k, c: [e.lat, e.lon] }); } else if (t.golf === "fairway" && r) d.fairways.push(r); else if (t.golf === "clubhouse" && r) d.house = mid(r); }
    return d; });
}
const lineYds = (l: LL[]) => l.slice(1).reduce((s, p, i) => s + geoYards(l[i], p), 0);
/** The truth of a course that is drawn whole: hole number -> green, start. Null unless every number is there once and every line ends on its own green. */
export function truthOf(d: Drawn): Map<number, { green: string; start: LL; yards: number }> | null {
  const m = new Map<number, any>(), used = new Set<string>(); if (![9, 18].includes(d.lines.length)) return null;
  for (const l of d.lines) { if (l.ref == null || l.ref < 1 || l.ref > d.lines.length || m.has(l.ref)) return null; const end = l.line[l.line.length - 1], g = d.greens.map((q) => ({ q, d: geoYards(q.c, end) })).sort((a, b) => a.d - b.d)[0]; if (!g || g.d > 35 || used.has(g.q.id)) return null; used.add(g.q.id); m.set(l.ref, { green: g.q.id, start: l.line[0], yards: lineYds(l.line) }); }
  return m;
}
/** Prepared cards by course: every tee's yards for every hole. A course with several layouts is left out: which ground is whose is another question. */
export function readCards(list: any[]): Record<string, { holes: SolveHole[] }> {
  const o: Record<string, { holes: SolveHole[] }> = {};
  for (const c of list) { if (c.layouts?.length !== 1) continue; const l = c.layouts[0], par = (l.lines || []).find((x: any) => x.kind === "par" && x.values)?.values.split(" ").map(Number) || [], T = (l.tees || []).map((t: any) => String(t.yards || "").split(" ").map(Number)).filter((t: number[]) => t.length >= 9), n = T[0]?.length; if (!n) continue;
    o[`osm_${c.id}`] = { holes: Array.from({ length: n }, (_, i) => ({ num: i + 1, par: par[i] || null, yards: T.map((t: number[]) => t[i]).filter((y: number) => y > 0) })) }; }
  return o;
}
/** Every hole of a club in one row: one layout, or its nines after each other (Red 1-9, White 1-9, Blue 1-9), each with its number on the ground. */
export function wholeCard(c: any): SolveHole[] | null {
  const parts = (c.layouts || []).map((l: any) => { const T = (l.tees || []).map((t: any) => String(t.yards || "").split(" ").map(Number)).filter((t: number[]) => t.length === 9 || t.length === 18), par = (l.lines || []).find((x: any) => x.kind === "par" && x.values)?.values.split(" ").map(Number) || [], n = T.length ? Math.max(...T.map((t: number[]) => t.length)) : 0; return Array.from({ length: n }, (_, i) => ({ ref: i + 1, par: par[i] || null, yards: T.map((t: number[]) => t[i]).filter((y: number) => y > 0) })); });
  if (!parts.length || (parts.length > 1 && parts.some((p: any[]) => p.length !== 9)) || parts.some((p: any[]) => !p.length || p.some((h) => !h.yards.length))) return null; return parts.flat().map((h: any, i: number) => ({ num: i + 1, ...h }));
}
const rng = (s: number) => () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
/** SIMULATED: a card for a drawn course. Each tee box near the start of a line prints its length along the line, off by what cards are off. */
export function madeUpCard(d: Drawn, truth: NonNullable<ReturnType<typeof truthOf>>, R: () => number): SolveHole[] {
  const gauss = () => Math.sqrt(-2 * Math.log(R() || 1e-9)) * Math.cos(2 * Math.PI * R());
  return [...truth].sort((a, b) => a[0] - b[0]).map(([num, t]) => { const off = gauss() * (4 + 0.012 * t.yards), base = t.yards + off, y = [base, base * (0.94 + R() * 0.03), base * (0.8 + R() * 0.08)].map((v) => Math.round(v + gauss() * 4)); return { num, par: t.yards < 235 ? 3 : t.yards < 455 ? 4 : 5, yards: y }; });
}

if (process.argv[1] && process.argv[1].endsWith("solve.ts")) {
  if (process.argv.includes("--mark")) { const i = process.argv.indexOf("--mark"), f = process.argv[i - 1], said = new Map(process.argv[i + 1].split(",").flatMap((p) => JSON.parse(readFileSync(p, "utf8")).map((r: any) => [r.id, r]))) as Map<string, any>; let n = 0;
    const list = JSON.parse(readFileSync(f, "utf8")).map((c: any) => { const r = said.get(`osm_${c.id}`), { fits: _f, ...rest } = c; if (!r || r.verdict === "cannot tell") return rest; n++; return { ...rest, fits: [r.same, r.holes] }; }); writeFileSync(f, `[\n${list.map((c: any) => JSON.stringify(c)).join(",\n")}\n]\n`); console.log(`${n} of ${list.length} marked`); process.exit(0); }
  const a = process.argv.slice(2), opt = (n: string, d = "") => { const i = a.indexOf(n); return i >= 0 ? a[i + 1] : d; }, area = a[0], cardFile = opt("--cards") || (a[1] && !a[1].startsWith("--") ? a[1] : ""), cards = cardFile ? readCards(JSON.parse(readFileSync(cardFile, "utf8"))) : null;
  const ids = opt("--ids") ? new Set(opt("--ids").split(",")) : null, all = loadArea(area);
  if (a.includes("--test")) {
    const hide = opt("--hide", "lines"), R = rng(Number(opt("--seed", "1"))), verbose = a.includes("--list"); let set = all.map((d) => ({ d, truth: truthOf(d) })).filter((x) => x.truth && x.d.greens.length >= x.truth.size && x.d.tees.length >= x.truth.size && (!ids || ids.has(x.d.id)) && (!cards || cards[x.d.id]?.holes.length === x.truth.size)) as { d: Drawn; truth: NonNullable<ReturnType<typeof truthOf>> }[];
    set = set.map((x) => ({ x, k: R() })).sort((p, q) => p.k - q.k).map((p) => p.x).slice(0, Number(opt("--n", "9999"))); const [pk, pn] = opt("--part", "1/1").split("/").map(Number); set = set.filter((_, i) => i % pn === pk - 1);
    const T = { courses: 0, whole: 0, holes: 0, right: 0, sure: 0, sureRight: 0, wholeSure: 0, wholeSureRight: 0 }, rows: any[] = [], ms: number[] = [];
    for (const { d, truth } of set) {
      const card: SolveHole[] = cards ? cards[d.id].holes : madeUpCard(d, truth, R), keep = hide === "some" ? d.lines.filter(() => R() < 0.6) : [], x: SolveInput = { greens: d.greens, tees: d.tees, fairways: d.fairways, lines: hide === "some" ? keep : [], house: d.house, card }, t0 = performance.now(), r = solveCourse(x, prepareGround(x)); ms.push(performance.now() - t0);
      const test = r.holes.filter((h) => hide !== "some" || !keep.some((l) => l.ref === h.num)), good = (h: any) => h.green === truth.get(h.num)!.green, n = test.length, right = test.filter(good).length, sure = test.filter((h) => h.sure), sr = sure.filter(good).length; if (!r.ok) { rows.push([d.name, r.reason]); }
      T.courses++; T.holes += r.ok ? n : truth.size; T.right += right; T.sure += sure.length; T.sureRight += sr; if (r.ok && right === n) T.whole++; if (r.ok && sure.length === n) { T.wholeSure++; if (right === n) T.wholeSureRight++; }
      for (const h of test) rows.push([d.id, h.num, good(h) ? 1 : 0, h.margin, r.fit, h.yards, h.printed, h.walk]);
      const told = verbose && r.ok && right < n ? solveCourse(x, undefined, { quick: true, fix: Object.fromEntries([...truth].map(([k, v]) => [k, v.green])) }) : null;
      if (verbose) console.log(`${String(right).padStart(2)}/${String(n).padEnd(3)} sure ${String(sr).padStart(2)}/${String(sure.length).padEnd(3)} fit ${r.fit.toFixed(1).padStart(5)}  greens ${d.greens.length} tees ${d.tees.length}  ${d.id} ${d.name}${told ? `  (its own cost ${r.cost}, the truth's ${told.ok ? told.cost : "none"})` : ""}`);
    }
    const pc = (p: number, q: number) => (q ? `${((100 * p) / q).toFixed(1)}%` : "-"); ms.sort((p, q) => p - q);
    console.log(JSON.stringify({ card: cards ? "the club's own" : "SIMULATED", hidden: hide === "some" ? "about four of ten holes" : "every hole line", courses: T.courses, "whole course right": `${T.whole} (${pc(T.whole, T.courses)})`, holes: T.holes, "hole right": pc(T.right, T.holes), "called sure": pc(T.sure, T.holes), "sure and right": pc(T.sureRight, T.sure), "sure and wrong": T.sure - T.sureRight, "whole course sure": T.wholeSure, "of them right": T.wholeSureRight, secondsMedian: (ms[ms.length >> 1] / 1000).toFixed(1), secondsMost: (ms[ms.length - 1] / 1000).toFixed(1) }, null, 1));
    if (opt("--rows")) writeFileSync(opt("--rows"), JSON.stringify(rows));
  } else if (a.includes("--check")) {
    const [pk, pn] = opt("--part", "1/1").split("/").map(Number), list = (JSON.parse(readFileSync(cardFile, "utf8")) as any[]).filter((c, i) => i % pn === pk - 1 && (!ids || ids.has(`osm_${c.id}`))), out: any[] = [];
    for (const c of list) { const d = all.find((q) => q.id === `osm_${c.id}`), card = d && wholeCard(c); if (!d || !card) continue; const N = card.length, numbered = d.lines.filter((l) => l.ref != null); if (numbered.length < N) continue;
      const x: SolveInput = { greens: d.greens, tees: d.tees, fairways: d.fairways, lines: d.lines.map((l) => ({ ...l, ref: null })), house: d.house, card, turn: Array.from({ length: Math.ceil(N / 9) - 1 }, (_, i) => 10 + 9 * i) }, gd = prepareGround(x), r = solveCourse(x, gd), at = new Map(d.lines.map((l, i) => [gd.x.greens[gd.L[i].g].id, l.ref]));
      const say = r.holes.map((h) => ({ num: h.ref ?? h.num, nine: N > 18 ? Math.ceil(h.num / 9) : 0, map: h.green ? at.get(h.green) ?? null : null, margin: h.margin, sure: h.sure, yards: h.yards, printed: h.printed })), good = say.filter((h) => h.map === h.num), other = say.filter((h) => h.map != null && h.map !== h.num && h.sure);
      const verdict = !r.ok || r.fit > 3 ? "cannot tell" : other.length ? "differs" : good.length === N ? "agrees" : good.length >= N * 0.8 ? "agrees, not on every hole" : "cannot tell"; out.push({ id: d.id, name: c.name, holes: N, verdict, same: good.length, sure: good.filter((h) => h.sure).length, fit: r.fit, other: other.map((h) => [h.num, h.map, h.margin]) });
      console.log(`${verdict.padEnd(26)} ${String(good.length).padStart(2)}/${N} fit ${r.fit.toFixed(1).padStart(5)}  ${d.id} ${c.name}${other.length ? `: ${other.map((h) => `the card's ${h.num} is the map's ${h.map}`).join(", ")}` : ""}`); }
    if (opt("--out")) writeFileSync(opt("--out"), JSON.stringify(out));
  } else {
    const out = opt("--out", "solved"); mkdirSync(out, { recursive: true }); let n = 0;
    for (const d of all) { const c = cards?.[d.id]; if (!c || (ids && !ids.has(d.id))) continue; const x: SolveInput = { greens: d.greens, tees: d.tees, fairways: d.fairways, lines: d.lines, house: d.house, card: c.holes }, r = solveCourse(x); n++; writeFileSync(join(out, `${d.id}.json`), JSON.stringify({ id: d.id, name: d.name, ...r })); console.log(`${d.id} ${d.name}: ${r.ok ? `${r.holes.filter((h) => h.green).length}/${r.holes.length} placed, ${r.sure} sure, fit ${r.fit}` : r.reason}`); }
    console.log(`${n} courses`);
  }
}
