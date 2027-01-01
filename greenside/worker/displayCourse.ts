// DISPLAY-B — the course a club's displays draw (Course Management Live Course, the clubhouse dashboard, TV mode and
// the shared display link). PURE helpers; the routes live in worker/index.ts.
//
// Architecture (each rule has a test in worker/display_course_test.mjs):
//  1. The course is PERMANENT, live activity is an overlay. A display asks for the course by the club's catalog
//     identity (Organization `displayCourse`), never through a round: with nobody playing the course is still drawn.
//  2. Geometry comes through the one shared-map path golfers use (worker/sharedMap.ts loadCourseMap + stampAssoc +
//     enforceHolds, catalog identity only). A display never names a coordinate or a course of its own, so it cannot be
//     handed another course's holes; a hole the catalog holds is not drawn; a map withheld because it cannot be
//     this scorecard (or blends several courses) is not drawn at all. QA4: a map that is not positively validated
//     yet is drawn ONLY when it is clearly this course's own ground (displayDrawsUnvalidated: the map source names the
//     same course, and nothing measured speaks against the scorecard); otherwise the display says the map is being
//     checked. A drawing carries no distance, but a club's wall must not show another course.
//  3. What leaves the server is a drawing: hole numbers, pars, centre lines, tees, greens, fairways, bunkers and water.
//     No yardage and no distance is sent (a display measures nothing).
//  4. A group gets a MARKER only when (a) it is on the public pace board already (anonymous tracking number), (b) its
//     current hole comes from a golfer's own shared location (a fresh, accurate fix with the app's hole: pace
//     `posSource` "gps"), and (c) its round is played on THIS course as the whole course. The marker is the tracking
//     number and the hole: no coordinate, name, group id or round code is added to the public payload.
import { courseMapIdent } from "../src/lib/courseMapIdentity";
import { mapScope } from "../src/lib/teeAssoc";
import { nameTokens } from "../src/lib/courseIdentify";

export type DisplayCourseRef = { cid: string; name: string; at: [number, number] | null; auto?: boolean; layout?: string | null };
export type DisplayHole = {
  n: number; par: number | null;
  line: [number, number][]; tee: [number, number] | null; green: [number, number] | null;
  greenPoly: [number, number][]; fairways: [number, number][][]; tees: [number, number][][];
  bunkers: [number, number][][]; water: [number, number][][]; /** large water: each its outline, then its islands */ lakes?: [number, number][][][];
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

/** Water with islands, or a lake or river of which each hole keeps its own part (`cut`): drawn without an edge line, so the parts read as one. */
const lake = (x: any) => !!x && x.kind === "water" && (x.cut === true || (Array.isArray(x.holes) && x.holes.length > 0));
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
      bunkers: rings(hz.filter((x: any) => x && x.kind === "bunker"), 12), water: rings(hz.filter((x: any) => x && x.kind === "water" && !lake(x)), 8), ...(hz.some(lake) ? { lakes: hz.filter(lake).slice(0, 6).map((x: any) => [ring(x.poly, 160), ...rings(x.holes, 12)]) } : {}),
    });
  }
  out.holes.sort((a, b) => a.n - b.n); out.held = [...new Set(out.held)].sort((a, b) => a - b);
  const want = Number.isInteger(cardHoles) && cardHoles > 0 ? cardHoles : 0;
  for (let i = 1; i <= want; i++) if (!seen.has(i) && !out.held.includes(i)) out.missing.push(i);
  let s = 90, w = 180, n = -90, e = -180;
  for (const h of out.holes) for (const p of [...h.line, ...(h.green ? [h.green] : []), ...h.greenPoly, ...h.fairways.flat(), ...h.bunkers.flat(), ...h.tees.flat()]) { if (p[0] < s) s = p[0]; if (p[0] > n) n = p[0]; if (p[1] < w) w = p[1]; if (p[1] > e) e = p[1]; }
  if (out.holes.length) out.bounds = [r6(s), r6(w), r6(n), r6(e)];
  return out;
}

/** QA4 — may a display draw a map that is NOT positively validated (and not verified)? Only when it is clearly this
 *  course's own ground and not another course's geometry:
 *    - the map source's course (the OpenStreetMap boundary the holes were taken from) carries the SAME name as the
 *      catalog course, word for word once generic words ("golf", "club", "course" ...) are set aside. A map with no
 *      source name (drawn by hand, or holes found without a named boundary) does not qualify; nor does a facility
 *      name that is only part of the course's name (the other eighteen of the same club);
 *    - where an authoritative scorecard was compared, no mapped hole fails its row and the verdict is not a rejection;
 *    - the build did not blend several courses and its numbers were not taken from the scorecard.
 *  Anything else is "checking": the display says the map is being checked and draws nothing. */
export function displayDrawsUnvalidated(served: any, courseName: string | null | undefined, byAdmin = false): boolean {
  if (!served || served.ambiguous || (served.numbering && (served.numbering.by === "card" || served.numbering.by === "withheld"))) return false;
  const a0 = served.assoc; if (a0 && (a0.status === "mismatch" || Number(a0.fails) > 0)) return false;
  // a map an administrator saved under THIS course's record (drawn or corrected by a person for this course) is not
  // another course's geometry by accident; it is drawn although no scorecard has validated it yet, also while it is
  // too incomplete to be judged at all ("unknown": a few holes published so far)
  if (byAdmin) return true;
  if (a0 && a0.status === "unknown") return false;
  const A = [...new Set(nameTokens(courseName))].sort(), B = [...new Set(nameTokens(typeof served.osmName === "string" ? served.osmName : ""))].sort();
  if (!A.length || A.length !== B.length || A.some((t, i) => t !== B[i])) return false;
  const a = served.assoc; if (a && (a.status === "mismatch" || a.status === "unknown" || Number(a.fails) > 0)) return false;
  return true;
}
/** What a display is told about the course's map. `checking`: geometry exists but the catalog withholds it. */
export function displayStateOf(served: any | null, drawn: DisplayMap, courseName?: string | null, byAdmin = false): DisplayState {
  if (served && served.available && Array.isArray(served.holes)) {
    // A map that cannot be this scorecard, or blends several courses, is never drawn. One that is only "not validated
    // yet" is drawn when it is clearly this course's own ground (see displayDrawsUnvalidated), and not otherwise.
    if (served.serverHeld === "all" || (served.guidance === "withheld" && (served.guidanceWhy !== "unvalidated" || !displayDrawsUnvalidated(served, courseName, byAdmin)))) return "checking";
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

// ---- GAP3: composed nines and clubs with several courses ----
const ninesOf = (layout: string | null | undefined): string[] => (layout && layout.startsWith("n:") ? layout.slice(2).split("+") : []);
/** "n:red+white" -> "Red + White" (the nine names as the catalog normalises them; a label, never an identity). */
export const layoutLabel = (layout: string | null | undefined): string => ninesOf(layout).map((n) => n.charAt(0).toUpperCase() + n.slice(1)).join(" + ");
/** The id a display names a listed course by: "<cid>" or "<cid>/n:<nine>+<nine>". */
export const displayCourseKey = (dc: { cid: string; layout?: string | null }) => `${dc.cid}${dc.layout ? "/" + dc.layout : ""}`;
/**
 * The hole a round's group is drawn on, on THIS display's course, or null when it must not be drawn there.
 *  - whole course on the display: the round must be played on it as the whole course (rule 4c); same hole number.
 *  - composed nines on the display: the round must be on the same catalog course AND on composed nines; its hole is
 *    translated through the NINE it belongs to (round hole 12 of Blue + Red is Red 3: on a Red + White display that is
 *    hole 3, on a White + Red display hole 12). A nine the display does not show: not drawn. Nine names come from the
 *    round's own snapshot; nines are nine holes each (a facility of named nines), anything else is not drawn.
 */
export function displayHoleFor(st: any, dc: DisplayCourseRef | null, hole: number): number | null {
  if (!st || !dc || !Number.isInteger(hole) || hole < 1) return null;
  const want = ninesOf(dc.layout);
  if (!want.length) return roundOnCourse(st, dc) ? hole : null;
  const id = courseMapIdent({ courseId: st.courseId, layout: st.courseLayout, nines: st.nines });
  if (!id || id.cid !== dc.cid || !id.layout) return null;
  const played = ninesOf(id.layout);
  const i = Math.floor((hole - 1) / 9), k = ((hole - 1) % 9) + 1;
  if (i >= played.length) return null;
  const j = want.indexOf(played[i]);
  return j < 0 ? null : j * 9 + k;
}

/** Markers with the hole each is drawn on (rule 4 + displayHoleFor). `groups` = computeField(...).groups. */
export function displayMarkerHoles(groups: any[], tv: Record<string, number>, rounds: any[], dc: DisplayCourseRef | null): { no: number; hole: number }[] {
  if (!dc) return [];
  const byCode = new Map<string, any>(); for (const r of rounds) if (r && r.code) byCode.set(String(r.code), r);
  const out: { no: number; hole: number }[] = [];
  for (const g of groups) {
    const no = tv[g.key]; if (no == null) continue;
    if (g.posSource !== "gps" || !(g.curHole > 0) || g.status === "done") continue;
    const rnd = byCode.get(String(g.eventCode)); if (!rnd || rnd.paceOnly) continue;
    const hole = displayHoleFor(rnd.state, dc, Number(g.curHole)); if (hole == null) continue;
    out.push({ no, hole });
  }
  return out.sort((a, b) => a.no - b.no);
}

/** Tracking numbers that may be drawn on the course (rule 4). `groups` = computeField(...).groups. */
export function displayMarkers(groups: any[], tv: Record<string, number>, rounds: any[], dc: DisplayCourseRef | null): number[] {
  return displayMarkerHoles(groups, tv, rounds, dc).map((m) => m.no);
}
