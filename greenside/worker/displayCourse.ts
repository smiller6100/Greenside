// DISPLAY-B — the course a club's displays draw (Course Management Live Course, the clubhouse dashboard, TV mode and
// the shared display link). PURE helpers; the routes live in worker/index.ts.
//
// Architecture (each rule has a test in worker/display_course_test.mjs):
//  1. The course is PERMANENT, live activity is an overlay. A display asks for the course by the club's catalog
//     identity (Organization `displayCourse`), never through a round: with nobody playing the course is still drawn.
//  2. Geometry comes through the one shared-map path golfers use (worker/sharedMap.ts loadCourseMap + stampAssoc +
//     enforceHolds, catalog identity only). A display never names a coordinate or a course of its own, so it cannot be
//     handed another course's holes; a hole the catalog holds is not drawn; a withheld map is not drawn at all.
//  3. What leaves the server is a drawing: hole numbers, pars, centre lines, tees, greens, fairways, bunkers and water.
//     No yardage and no distance is sent (a display measures nothing).
//  4. A group gets a MARKER only when (a) it is on the public pace board already (anonymous tracking number), (b) its
//     current hole comes from a golfer's own shared location (a fresh, accurate fix with the app's hole: pace
//     `posSource` "gps"), and (c) its round is played on THIS course as the whole course. The marker is the tracking
//     number and the hole: no coordinate, name, group id or round code is added to the public payload.
import { courseMapIdent } from "../src/lib/courseMapIdentity";
import { mapScope } from "../src/lib/teeAssoc";

export type DisplayCourseRef = { cid: string; name: string; at: [number, number] | null; auto?: boolean };
export type DisplayHole = {
  n: number; par: number | null;
  line: [number, number][]; tee: [number, number] | null; green: [number, number] | null;
  greenPoly: [number, number][]; fairways: [number, number][][]; tees: [number, number][][];
  bunkers: [number, number][][]; water: [number, number][][];
};
export type DisplayState = "mapped" | "checking" | "unmapped" | "unavailable" | "unset";
export type DisplayMap = { holes: DisplayHole[]; held: number[]; missing: number[]; bounds: [number, number, number, number] | null };

const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
const pt = (p: any): [number, number] | null => Array.isArray(p) && Number.isFinite(Number(p[0])) && Number.isFinite(Number(p[1])) && Math.abs(Number(p[0])) <= 90 && Math.abs(Number(p[1])) <= 180 && !(Number(p[0]) === 0 && Number(p[1]) === 0) ? [r6(Number(p[0])), r6(Number(p[1]))] : null;
const ring = (poly: any, cap = 120): [number, number][] => {
  const a = (Array.isArray(poly) ? poly : []).map(pt).filter(Boolean) as [number, number][];
  if (a.length <= cap) return a;
  const step = a.length / cap; const out: [number, number][] = [];
  for (let i = 0; i < cap; i++) out.push(a[Math.floor(i * step)]);
  return out;
};
const rings = (l: any, max: number): [number, number][][] => (Array.isArray(l) ? l : []).map((x: any) => ring(x && !Array.isArray(x) && Array.isArray(x.poly) ? x.poly : x)).filter((x) => x.length >= 3).slice(0, max);

/** The drawing of a served hole map (after stampAssoc + enforceHolds(map, false)): held holes are listed, not drawn. */
export function projectDisplayMap(map: any, cardHoles: number): DisplayMap {
  const out: DisplayMap = { holes: [], held: [], missing: [], bounds: null };
  if (!map || !map.available || !Array.isArray(map.holes)) return out;
  const seen = new Set<number>();
  for (const h of map.holes) {
    const n = Number(h?.ref);
    if (!Number.isInteger(n) || n < 1 || n > 54) continue; // an unnumbered hole cannot be labelled: not drawn
    if (h.held) { out.held.push(n); continue; }
    if (seen.has(n)) continue; // (a number mapped twice is held by the server; this is the last line of defence)
    const tee = pt(h.tee), green = pt(h.greenC);
    const line = ring(h.line, 40);
    const useLine = line.length >= 2 ? line : tee && green ? [tee, green] : [];
    if (!useLine.length && !green) continue; // nothing that places the hole
    seen.add(n);
    const hz = Array.isArray(h.hazards) ? h.hazards : [];
    out.holes.push({
      n, par: Number.isInteger(Number(h.par)) && Number(h.par) >= 3 && Number(h.par) <= 6 ? Number(h.par) : null,
      line: useLine, tee, green, greenPoly: ring(h.green, 60), fairways: rings(h.fairways, 6), tees: rings(h.tees, 6),
      bunkers: rings(hz.filter((x: any) => x && x.kind === "bunker"), 12), water: rings(hz.filter((x: any) => x && x.kind === "water"), 8),
    });
  }
  out.holes.sort((a, b) => a.n - b.n); out.held = [...new Set(out.held)].sort((a, b) => a - b);
  const want = Number.isInteger(cardHoles) && cardHoles > 0 ? cardHoles : 0;
  for (let i = 1; i <= want; i++) if (!seen.has(i) && !out.held.includes(i)) out.missing.push(i);
  let s = 90, w = 180, n = -90, e = -180;
  for (const h of out.holes) for (const p of [...h.line, ...(h.green ? [h.green] : []), ...h.greenPoly, ...h.fairways.flat(), ...h.water.flat(), ...h.bunkers.flat(), ...h.tees.flat()]) { if (p[0] < s) s = p[0]; if (p[0] > n) n = p[0]; if (p[1] < w) w = p[1]; if (p[1] > e) e = p[1]; }
  if (out.holes.length) out.bounds = [r6(s), r6(w), r6(n), r6(e)];
  return out;
}

/** What a display is told about the course's map. `checking`: geometry exists but the catalog withholds it. */
export function displayStateOf(served: any | null, drawn: DisplayMap): DisplayState {
  if (served && served.available && Array.isArray(served.holes)) {
    if (served.serverHeld === "all" || served.guidance === "withheld") return "checking";
    return drawn.holes.length ? "mapped" : drawn.held.length ? "checking" : "unmapped";
  }
  return served && served.reason === "provider-unavailable" ? "unavailable" : "unmapped";
}

const hav = (a: [number, number], b: [number, number]) => { const R = 6371000, t = Math.PI / 180, dLa = (b[0] - a[0]) * t, dLn = (b[1] - a[1]) * t; const x = Math.sin(dLa / 2) ** 2 + Math.cos(a[0] * t) * Math.cos(b[0] * t) * Math.sin(dLn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
export const SAME_COURSE_M = 800;
/** Is this round played on the display's course, as the whole course (so its hole numbers are the map's)? */
export function roundOnCourse(st: any, dc: DisplayCourseRef | null): boolean {
  if (!st || !dc) return false;
  const id = courseMapIdent({ courseId: st.courseId, layout: st.courseLayout, nines: st.nines });
  if (id) return id.layout == null && id.cid === dc.cid;
  if (typeof st.courseId === "string" && st.courseId) return false; // an id the map path would not accept
  if (st.courseLayout === "nines" || (Array.isArray(st.nines) && st.nines.length)) return false;
  // No catalog id (custom card): the same named course at the same ground, or nothing.
  const la = Number(st.lat), ln = Number(st.lng);
  if (!dc.at || !Number.isFinite(la) || !Number.isFinite(ln)) return false;
  const a = mapScope(String(st.courseName || "")), b = mapScope(dc.name);
  return !!a && a === b && hav([la, ln], dc.at) <= SAME_COURSE_M;
}

/** Tracking numbers that may be drawn on the course (rule 4). `groups` = computeField(...).groups. */
export function displayMarkers(groups: any[], tv: Record<string, number>, rounds: any[], dc: DisplayCourseRef | null): number[] {
  if (!dc) return [];
  const byCode = new Map<string, any>(); for (const r of rounds) if (r && r.code) byCode.set(String(r.code), r);
  const out: number[] = [];
  for (const g of groups) {
    const no = tv[g.key]; if (no == null) continue;
    if (g.posSource !== "gps" || !(g.curHole > 0) || g.status === "done") continue;
    const rnd = byCode.get(String(g.eventCode)); if (!rnd || rnd.paceOnly) continue;
    if (!roundOnCourse(rnd.state, dc)) continue;
    out.push(no);
  }
  return out.sort((a, b) => a - b);
}
