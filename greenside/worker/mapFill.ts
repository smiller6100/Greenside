// "Auto-generate map" in the administrator's course map: what OpenStreetMap has is laid into the draft, by the one map builder every golfer's map is made
// with (`build`, parseHoleMap). (c) OpenStreetMap contributors, ODbL. Pure: it reads the draft and the map answer and returns a new draft; nothing is saved.
//
// The rule is one sentence: only what is empty is filled. A tee, a green, a line, a green outline, or any tee box, fairway, rough, bunker or water a person
// has drawn stays exactly as it is, and so does "none here", which a person said about the hole. A hole that is not in the draft is taken whole.
//
// A hole drawn by hand is handed to the builder as if a mapper had drawn it (its own line, its own number), so greens, tee boxes, sand and water are given
// to it by the same rules as everywhere else. What OpenStreetMap does not have is reported as not drawn there, never as "there is none".
import { otherCourses } from "./osmCourse";

type Pt = [number, number];
export type FillKind = "green" | "teebox" | "fairway" | "rough" | "bunker" | "water";
export const FILL_KINDS: FillKind[] = ["green", "teebox", "fairway", "rough", "bunker", "water"];
export interface FillRow { ref: number; hole?: "added"; added: Partial<Record<FillKind, number>>; /** nothing drawn on OpenStreetMap for this hole */ notDrawn: FillKind[] }
export interface FillResult { ok: boolean; error?: "partial" | "no-geometry"; holes: any[]; rows: FillRow[]; /** hole numbers OpenStreetMap could not give */ missing: number[]; /** several courses or nines on this ground: a person says which */ choose?: true; boundary?: Pt[][]; osmName?: string | null }

const okPt = (p: any): p is Pt => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);
const ring = (r: any): Pt[] => (Array.isArray(r) ? r.filter(okPt).map((p) => [Number(p[0].toFixed(7)), Number(p[1].toFixed(7))] as Pt) : []);
const metres = (a: Pt, b: Pt) => Math.hypot((a[0] - b[0]) * 110540, (a[1] - b[1]) * 111320 * Math.cos((a[0] * Math.PI) / 180));
const inside = (p: Pt, r: Pt[]) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][0] > p[0] !== r[j][0] > p[0] && p[1] < ((r[j][1] - r[i][1]) * (p[0] - r[i][0])) / (r[j][0] - r[i][0]) + r[i][1]) c = !c; return c; };
const rings = (l: any) => (Array.isArray(l) ? l.map(ring).filter((r) => r.length >= 3) : []);
const hz = (h: any, kind: string) => (Array.isArray(h?.hazards) ? h.hazards : []).filter((z: any) => z?.kind === kind && Array.isArray(z.poly) && z.poly.length >= 3).map((z: any) => ({ kind, poly: ring(z.poly), ...(Array.isArray(z.holes) && z.holes.length ? { holes: rings(z.holes) } : {}) }));

/** A built hole in the shapes a draft keeps (worker/CourseCatalog.ts cleanDraftHoles). */
const asDraft = (h: any, ref: number) => ({ ref, o: null, par: h.par ?? null, tee: okPt(h.tee) ? ring([h.tee])[0] : null, greenC: okPt(h.greenC) ? ring([h.greenC])[0] : null, line: ring(h.line).length >= 2 ? ring(h.line) : [], green: ring(h.green).length >= 3 ? ring(h.green) : null, tees: rings(h.tees), fairways: rings(h.fairways), rough: rings(h.rough), hazards: [...hz(h, "bunker"), ...hz(h, "water")], marks: [], teePts: {} });
const count = (h: any): Record<FillKind, number> => ({ green: h.green ? 1 : 0, teebox: h.tees?.length || 0, fairway: h.fairways?.length || 0, rough: h.rough?.length || 0, bunker: hz(h, "bunker").length, water: hz(h, "water").length });

/** `keep`: kinds a person emptied on a hole in this draft (they are left empty). `only`: one hole. `want`: the hole numbers the course has. */
export function fillMap(elements: any[], at: { lat: number; lng: number; name?: string | null }, draft: any[], o: { only?: number | null; want?: number[]; keep?: Record<string, FillKind[]> }, build: (els: any[], byHand: boolean) => any): FillResult {
  const holes: any[] = JSON.parse(JSON.stringify(draft || [])), rows: FillRow[] = [], only = o.only ?? null, mineOnly = (ref: number) => only == null || ref === only;
  const std = build(elements, false); if (std?.partial) return { ok: false, error: "partial", holes, rows, missing: [] };
  const have = std?.available && Array.isArray(std.holes) ? (std.holes as any[]).filter((h) => Number.isInteger(h?.ref) && h.ref >= 1 && h.ref <= 36) : [], choose = !!std?.ambiguous, from = new Map<number, any>(choose ? [] : have.map((h) => [h.ref, h]));
  const ends = (h: any): [Pt, Pt] | null => { const a = h.tee || h.line?.[0], b = h.greenC || h.line?.[h.line.length - 1]; return okPt(a) && okPt(b) && a !== b && metres(a, b) > 25 ? [a, b] : null; };
  // 1. A hole with only a tee or only a green: the rest comes from the mapped hole of the same number, when the point that is there is that hole's own.
  for (const h of holes) { if (!mineOnly(h.ref) || ends(h)) continue; const m = from.get(h.ref), p = h.greenC || h.tee; if (!m || !okPt(m.tee) || !okPt(m.greenC)) continue;
    if (p && metres(p, h.greenC ? m.greenC : m.tee) > 60) continue; if (!h.tee) h.tee = ring([m.tee])[0]; if (!h.greenC) h.greenC = ring([m.greenC])[0]; if (!h.line?.length) h.line = p ? [] : ring(m.line); }
  // 2. The holes drawn by hand, each handed to the builder as a mapped hole. No course outline goes with them: the line says where the hole is.
  // Every other hole known here goes along, so a bunker or a tee box between two of them is given to the nearer one.
  const drawn = holes.filter((h) => mineOnly(h.ref) && ends(h)), refs = new Set(holes.map((h) => h.ref)), others = drawn.length ? [...holes.filter((h) => !mineOnly(h.ref)), ...[...from.values()].filter((h) => !refs.has(h.ref))].filter(ends) : [], ground = (elements || []).filter((e) => e?.tags?.golf !== "hole" && e?.tags?.leisure !== "golf_course");
  const ways = [...drawn, ...others].map((h, i) => { const [a, b] = ends(h)!, mid = (h.line || []).length > 2 ? h.line.slice(1, -1) : []; return { type: "way", id: 9e12 + i, tags: { golf: "hole", ref: String(h.ref), ...(h.par ? { par: String(h.par) } : {}) }, geometry: [a, ...mid, b].map((p: Pt) => ({ lat: p[0], lon: p[1] })) }; });
  const built = ways.length ? build([...ground, ...ways], true) : null; if (built?.partial) return { ok: false, error: "partial", holes: draft, rows: [], missing: [] };
  const got = new Map<number, any>((built?.available && Array.isArray(built.holes) ? built.holes : []).map((h: any) => [Number(h.ref), h]));
  for (const h of drawn) {
    const src = got.get(h.ref), row: FillRow = { ref: h.ref, added: {}, notDrawn: [] }, f = src ? asDraft(src, h.ref) : null, was = count(h), gone = new Set<string>([...(Array.isArray(h.none) ? h.none : []), ...(o.keep?.[String(h.ref)] || [])]), g = ends(h)![1];
    if (f?.green && !(inside(g, f.green as Pt[]) || (f.green as Pt[]).some((p) => metres(p, g) <= 12))) f.green = null; // another hole's green
    const can = f ? count(f) : null;
    for (const k of FILL_KINDS) {
      if (was[k] || gone.has(k)) continue; if (!f || !can![k]) { row.notDrawn.push(k); continue; } row.added[k] = can![k];
      if (k === "green") h.green = f.green; else if (k === "teebox") h.tees = f.tees; else if (k === "fairway") h.fairways = f.fairways; else if (k === "rough") h.rough = f.rough; else h.hazards = [...(h.hazards || []), ...hz(f, k)];
    }
    rows.push(row);
  }
  // 3. The holes that are not in the draft, whole; never one whose green is already another hole of the draft.
  const has = new Set(holes.map((h) => h.ref)), want = only != null ? [only] : o.want?.length ? o.want : [...from.keys()], missing: number[] = [];
  for (const ref of want) { if (has.has(ref)) continue; const m = from.get(ref); if (!m || !okPt(m.greenC) || holes.some((h) => { const e = h.greenC || h.line?.[h.line.length - 1]; return okPt(e) && metres(e, m.greenC) < 30; })) { missing.push(ref); continue; }
    const h = asDraft(m, ref), n = count(h); holes.push(h); has.add(ref); rows.push({ ref, hole: "added", added: Object.fromEntries(FILL_KINDS.filter((k) => n[k]).map((k) => [k, n[k]])), notDrawn: FILL_KINDS.filter((k) => !n[k]) }); }
  // The outline the map has around most of these greens; the smallest one when a course lies inside its resort.
  const ends2 = holes.map((h) => h.greenC || h.line?.[h.line.length - 1]).filter(okPt) as Pt[], tests: Pt[] = ends2.length ? ends2 : [[at.lat, at.lng]];
  const outer = otherCourses(elements || [], "").map((c) => (c.outline.type === "Polygon" ? [c.outline.coordinates[0]] : c.outline.coordinates.map((p: any) => p[0])).map((r: any[]) => ring(r.map((p) => [p[1], p[0]])))).filter((l) => tests.filter((p) => l.some((r: Pt[]) => inside(p, r))).length * 2 > tests.length);
  const size = (l: Pt[][]) => l.reduce((s, r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][1] * r[i][0] - r[i][1] * r[j][0]; return s + Math.abs(a); }, 0), boundary = outer.sort((a, b) => size(a) - size(b))[0];
  holes.sort((a, b) => a.ref - b.ref); rows.sort((a, b) => a.ref - b.ref);
  if (!rows.length && !boundary && !have.length) return { ok: false, error: "no-geometry", holes, rows, missing };
  return { ok: true, holes, rows, missing, ...(choose ? { choose: true as const } : {}), ...(boundary ? { boundary } : {}), osmName: std?.osmName || null };
}

export interface BuildGround { id: string | null; greens: { id: string; c: Pt; ring: Pt[] }[]; tees: { id: string; c: Pt }[]; fairways: Pt[][]; lines: { id: string; ref: number | null; line: Pt[] }[]; house: Pt | null }
/** Every green, tee box, fairway and hole line OpenStreetMap has on this course's ground, whether or not it says which hole they belong to: what "Build Course"
 *  (src/lib/courseSolver.ts) places the holes of the scorecard on. The ground is the outline this course has (`ext`, or the smallest one around its place), and a
 *  little beyond it; without an outline, everything within 1.5 km. */
export function groundOf(elements: any[], at: { lat: number; lng: number }, ext: string | null): BuildGround {
  const o: BuildGround = { id: null, greens: [], tees: [], fairways: [], lines: [], house: null }, geo = (g: any): Pt[] => (Array.isArray(g) ? g.filter((p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon)).map((p) => [Number(p.lat.toFixed(7)), Number(p.lon.toFixed(7))] as Pt) : []);
  const mid = (r: Pt[]): Pt => { let a = 0, x = 0, y = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const p = [r[i][0] - r[0][0], r[i][1] - r[0][1]], q = [r[j][0] - r[0][0], r[j][1] - r[0][1]], c = p[0] * q[1] - q[0] * p[1]; a += c; x += (p[0] + q[0]) * c; y += (p[1] + q[1]) * c; } const m = Math.abs(a) < 1e-14 ? [0, 0] : [x / (3 * a), y / (3 * a)]; return [Number((r[0][0] + m[0]).toFixed(7)), Number((r[0][1] + m[1]).toFixed(7))]; };
  const outlines = (elements || []).filter((e) => e?.tags?.leisure === "golf_course").flatMap((e) => otherCourses([e], "").map((c: any) => ({ id: `${e.type === "relation" ? "r" : "w"}${e.id}`, r: (c.outline.type === "Polygon" ? [c.outline.coordinates[0]] : c.outline.coordinates.map((p: any) => p[0])).map((r: any[]) => ring(r.map((p) => [p[1], p[0]]))) as Pt[][] })));
  const here: Pt = [at.lat, at.lng], span = (l: Pt[][]) => Math.max(...l.flat().map((p) => metres(p, l[0][0]))), own = outlines.find((x) => ext && x.id === ext) || outlines.filter((x) => x.r.some((r) => inside(here, r))).sort((a, b) => span(a.r) - span(b.r))[0];
  o.id = own?.id || null; const near = (p: Pt) => (own ? own.r.some((r) => inside(p, r) || r.some((q) => metres(p, q) < 40)) : metres(p, here) < 1500);
  for (const e of elements || []) { const t = e?.tags || {}, id = `${e?.type === "relation" ? "r" : e?.type === "node" ? "n" : "w"}${e?.id}`; if (!t.golf) continue;
    if (t.golf === "hole") { const l = geo(e.geometry); if (l.length > 1 && near(l[l.length - 1])) o.lines.push({ id, ref: /^\d{1,2}$/.test(String(t.ref || "").trim()) ? Number(t.ref) : null, line: l }); continue; }
    if (t.golf === "tee" && e.type === "node") { const c: Pt = [e.lat, e.lon]; if (okPt(c) && near(c)) o.tees.push({ id, c }); continue; }
    const r = geo(e.type === "relation" ? (e.members || []).find((m: any) => m?.type === "way" && (m.role || "outer") === "outer")?.geometry : e.geometry); if (r.length < 4) continue; const c = mid(r); if (!near(c)) continue;
    if (t.golf === "green") o.greens.push({ id, c, ring: r }); else if (t.golf === "tee") o.tees.push({ id, c }); else if (t.golf === "fairway") o.fairways.push(r); else if (t.golf === "clubhouse") o.house = c; }
  return o;
}
