// What OpenStreetMap has of every golf course in one state, course by course. (c) OpenStreetMap contributors, ODbL. It only reads: nothing here, and
// nothing that calls it, writes a course, a map or a task. Pure; the requests are made in worker/index.ts (/api/admin/osm-import).
//
// The list comes from the state's own boundary, so no neighbouring state is in it and no number per area limits it. Then each course is asked for by
// itself, whole, with its lakes and rivers, and read by the rules a golfer's request is read by (osmCard, parseHoleMap, holeShapes). A course nobody
// answered for, or answered only in part, stays on the list and is asked for again; after three times it is named, never dropped.
import { lostOuter, osmDeclared, otherCourses, osmCard, osmWhy, outlineBox } from "./osmCourse";
import { holeDoubts } from "../src/lib/holeShapes";
import { tidyCourseName } from "../src/lib/courseAlias";
import { stepCounts, toSettle, type SiteSaid } from "../src/lib/statewide";

export const STATES: Record<string, { iso: string; name: string }> = { wi: { iso: "US-WI", name: "Wisconsin" }, mi: { iso: "US-MI", name: "Michigan" }, il: { iso: "US-IL", name: "Illinois" }, mn: { iso: "US-MN", name: "Minnesota" } };
/** Every course that lies in the state (its own boundary, by its ISO code): tags and the square around the outline, no lines. */
export const stateQuery = (iso: string): string => `[out:json][timeout:60];area["ISO3166-2"="${iso}"]["admin_level"="4"]->.s;(way["leisure"="golf_course"](area.s);relation["leisure"="golf_course"](area.s););out tags bb;`;
/** Everything one course needs, in the square around it: holes, greens, sand, every outline, and all water with its whole relations. */
export function groundQuery({ lat, lng, half }: { lat: number; lng: number; half: number }): string {
  const dy = half / 111320, dx = dy / Math.cos((lat * Math.PI) / 180), kinds = ['["golf"]', '["leisure"="golf_course"]', '["natural"="water"]'];
  return `[out:json][timeout:25][bbox:${[lat - dy, lng - dx, lat + dy, lng + dx].map((v) => v.toFixed(6)).join(",")}];(${kinds.map((k) => `way${k};relation${k};`).join("")}node["golf"~"^(pin|green|tee)$"];);out geom;`;
}

/** One course: `st` todo, done, or failed (asked `tries` times, `why`). Read: `holes` mapped, `whole` the map has the complete card and says so, `code` and
 *  `why` when not, `geo` how much of the course is drawn (geoOf), `held` shapes a person must look at. From the catalog: `cid` the record GS2 has, `card` a scorecard, `conf` confirmed by a person. */
export interface SurveyRow { id: string; name: string; lat: number; lng: number; half: number; web?: 1; st: "todo" | "done" | "failed"; tries: number; holes?: number; drawn?: number; whole?: 1; geo?: Geo; /** nine holes, each of them whole, and nothing says that the course has only these: its own nine-hole scorecard does (tools/courses/coverage.py) */ nine?: 1; /** the holes that are not whole yet, when they are few and all others are */ lack?: number[]; code?: string; why?: string; held?: number; twice?: string; cid?: string; card?: 1; conf?: 1; /** what the ground looked like when it was read; `moved`: not what it was in the list before; `site`, `url`: what the club's own website said about its scorecard */ mark?: string; moved?: 1; site?: SiteSaid; url?: string; /** its scorecard was read by software; `asks`: what is left to settle; `at`: the holes whose shapes are held */ read?: 1; asks?: number; at?: number[]; /** added when the list is shown: a draft, archived, a map golfers get, rounds played */ draft?: 1; off?: 1; map?: 1; plays?: number; /** its saved map is confirmed by a person */ mapConf?: 1 }
export interface SurveyJob { /** the offline list it came from, and how old its ground is */ source?: { file: string; dataUntil: string }; status: string; region: string; name: string; dryRun: true; rows: SurveyRow[]; listed: boolean; asked: number; startedAt: number; updatedAt: number; lastMessage: string }
export const TRIES = 3;

/** How much of a course can be played from the map alone. complete: 9 or 18 holes numbered from 1 without a gap, each with a tee, a green and its outline, and
 *  nothing held back; nine of them only when the course itself says nine (they can be the half of an eighteen somebody has drawn so far). layouts: every hole
 *  of a bigger course is drawn that way and a person has to say which ones make a layout. partial: something is drawn. none: no hole is. */
export type Geo = "complete" | "layouts" | "partial" | "none";
export function geoOf(n: number, holes: any[], held: number, said: { holes: number | null }, code?: string): Geo {
  if (!n) return "none"; const whole = holes.length === n && !held && holes.every((h) => h.tee && h.greenC && h.green);
  if (!whole || code === "contradictory" || (said.holes != null && said.holes !== n)) return "partial";
  if (n > 18 && n % 9 === 0) return "layouts";
  const nums = holes.map((h) => Number(h.ref)).sort((a, b) => a - b); if ((n !== 9 && n !== 18) || nums.some((v, i) => v !== i + 1)) return n === 18 && code === "several-courses" ? "layouts" : "partial";
  return n === 18 || said.holes === 9 ? "complete" : "partial";
}

/** Which holes of a course drawn in part are left to map: the numbers nothing is drawn for, and holes without a tee, a green or its outline. Only where that
 *  can be said for certain: every number stands on one hole, and at least half of them are whole. The administrator is told the holes, not just "in part". */
export function lackOf(holes: any[], said: { holes: number | null }): number[] | null {
  const nums = holes.map((h) => Number(h.ref)), top = Math.max(0, ...nums), n = said.holes === 9 || said.holes === 18 ? said.holes : top > 9 ? 18 : 9;
  if (!holes.length || nums.some((v) => !Number.isInteger(v) || v < 1 || v > n) || new Set(nums).size !== nums.length) return null;
  const good = new Set(holes.filter((h) => h.tee && h.greenC && h.green).map((h) => Number(h.ref))), left = Array.from({ length: n }, (_, i) => i + 1).filter((v) => !good.has(v));
  return left.length && left.length <= n / 2 ? left : null;
}

/** How much is drawn, and what is left to do about it. */
export function drawnOf(n: number, holes: any[], doubt: number, said: { holes: number | null }, code?: string): Pick<SurveyRow, "geo" | "nine" | "lack"> {
  const geo = geoOf(n, holes, doubt, said, code), nine = geo === "partial" && n === 9 && said.holes == null && geoOf(n, holes, doubt, { holes: 9 }, code) === "complete", lack = geo === "partial" && !nine && !doubt && code !== "contradictory" ? lackOf(holes, said) : null;
  return { geo, ...(nine ? { nine: 1 as const } : {}), ...(lack ? { lack } : {}) };
}

export function surveyRows(elements: any[]): SurveyRow[] {
  const rows: SurveyRow[] = [];
  for (const e of elements || []) {
    const b = e?.bounds; if (!e?.tags || !b || (e.type !== "way" && e.type !== "relation")) continue;
    const at = outlineBox({ type: "Polygon", coordinates: [[[b.minlon, b.minlat], [b.maxlon, b.minlat], [b.maxlon, b.maxlat], [b.minlon, b.maxlat]]] }), name = tidyCourseName(String(e.tags.name || "").trim()).slice(0, 120), id = `osm_${e.type === "way" ? "w" : "r"}${e.id}`;
    if (!at) { rows.push({ id, name, lat: (b.minlat + b.maxlat) / 2, lng: (b.minlon + b.maxlon) / 2, half: 0, st: "failed", tries: TRIES, why: "The outline is too large to be one course." }); continue; }
    rows.push({ id, name, lat: +at.lat.toFixed(5), lng: +at.lng.toFixed(5), half: at.half, ...(e.tags.website || e.tags["contact:website"] ? { web: 1 as const } : {}), st: "todo", tries: 0 });
  }
  rows.sort((a, b) => Number(!a.name) - Number(!b.name) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  // The same name twice within a kilometre: one course drawn twice, or one inside its resort. Both stay; a person decides.
  const low = (s: string) => s.toLowerCase(); rows.forEach((r, i) => { const o = r.name && rows.find((x, j) => j !== i && low(x.name) === low(r.name) && Math.hypot((x.lat - r.lat) * 111320, (x.lng - r.lng) * 111320 * Math.cos((r.lat * Math.PI) / 180)) < 1000); if (o) r.twice = o.id; });
  return rows;
}

/** What the answer for one course says about it. `build` is the worker's own map builder. null = the answer is not all of it. */
export function readCourse(r: SurveyRow, elements: any[], build: (els: any[], lat: number, lng: number, osmId: string | null) => any): Partial<SurveyRow> | null {
  const ext = r.id.slice(4), type = ext[0] === "w" ? "way" : "relation", me = (elements || []).find((e) => e?.type === type && String(e.id) === ext.slice(1)); if (!me || lostOuter(me)) return null;
  const outline = otherCourses([me], "")[0]?.outline; if (!outline) return { holes: 0, code: "no-outline", why: "The outline of the course does not close." };
  const card = osmCard(outline, elements, { tags: me.tags, others: otherCourses(elements, ext), name: r.name }), n = card.ok ? card.holes.length : card.mapped;
  let map: any = null; try { map = n ? build(elements, r.lat, r.lng, ext) : null; if (map && !map.available) map = build(elements, r.lat, r.lng, null); /* an outline in several rings has one id for each */ } catch { map = null; } if (map?.partial) return null;
  const hs: any[] = map?.available && Array.isArray(map.holes) ? map.holes : [], bad = hs.filter((h) => holeDoubts(h).length), held = bad.reduce((s, h) => s + holeDoubts(h).length, 0), at = bad.map((h) => Number(h.ref)).filter((n) => n > 0);
  return { holes: n, drawn: hs.filter((h) => h.green).length, ...drawnOf(n, hs, held + (map?.ambiguous && n <= 18 ? 1 : 0), osmDeclared(me.tags), card.ok ? undefined : card.reason), ...(card.ok ? { whole: 1 as const } : { code: card.reason, why: osmWhy(card, me.tags) }), ...(held ? { held, ...(at.length ? { at } : {}) } : {}) };
}

/** A state's list as the offline engine wrote it (tools/courses/, src/courses/osm/<state>.json), read as strictly as an answer from a stranger: only the
 *  fields of a survey row, each of its own kind. Nothing about GS2 is taken from it. null = it is no such list. `was`: the list before this one. A course
 *  whose ground on OpenStreetMap is not what it was then is marked `moved`; what GS2 has of it is never touched. */
export function preparedRows(input: any, was: SurveyRow[] = []): SurveyRow[] | null {
  if (!Array.isArray(input) || !input.length || input.length > 5000) return null;
  const old = new Map(was.map((r) => [r.id, r.mark])), seen = new Set<string>(), out: SurveyRow[] = [], num = (v: any, max: number) => (Number.isInteger(v) && v >= 0 && v <= max ? v : undefined), txt = (v: any, n: number) => (typeof v === "string" && v ? v.slice(0, n) : undefined);
  for (const r of input) {
    if (!r || !/^osm_[wr]\d{1,14}$/.test(r.id) || seen.has(r.id) || !Number.isFinite(r.lat) || Math.abs(r.lat) > 90 || !Number.isFinite(r.lng) || Math.abs(r.lng) > 180 || !["done", "failed"].includes(r.st)) return null; seen.add(r.id);
    const geo = (["complete", "layouts", "partial", "none"] as Geo[]).find((g) => g === r.geo), site = (["card", "closed", "none", "unsure", "env", "down", "nosite"] as const).find((x) => x === r.site), mark = txt(r.mark, 40), url = txt(r.url, 200);
    const x: any = { id: r.id, name: tidyCourseName(txt(r.name, 120) || ""), lat: r.lat, lng: r.lng, half: num(r.half, 20000) || 0, st: r.st, tries: r.st === "failed" ? TRIES : 1, holes: num(r.holes, 200), drawn: num(r.drawn, 200), whole: r.whole ? 1 : undefined, geo, code: txt(r.code, 40), why: txt(r.why, 240), held: num(r.held, 999) || undefined, nine: r.nine && geo === "partial" && r.holes === 9 ? 1 : undefined, lack: geo === "partial" && Array.isArray(r.lack) && r.lack.length && r.lack.length <= 9 && r.lack.every((h: any) => Number.isInteger(h) && h > 0 && h <= 18) ? r.lack : undefined, at: Array.isArray(r.at) ? r.at.filter((h: any) => Number.isInteger(h) && h > 0 && h <= 90).slice(0, 18) : undefined, read: r.read ? 1 : undefined, asks: num(r.asks, 999) || undefined, twice: txt(r.twice, 24), web: r.web ? 1 : undefined, mark, site, url: url && /^https?:\/\//.test(url) ? url : undefined, moved: mark && old.get(r.id) && old.get(r.id) !== mark ? 1 : undefined };
    for (const k of Object.keys(x)) if (x[k] === undefined) delete x[k]; out.push(x);
  }
  return out;
}

/** The next course to ask for: those not asked yet, then the failed ones again. null = nothing left to ask. */
export const nextRow = (rows: SurveyRow[]): SurveyRow | null => rows.find((r) => r.st === "todo") || rows.filter((r) => r.st === "failed" && r.tries < TRIES).sort((a, b) => a.tries - b.tries)[0] || null;

/** A person has to look (src/lib/statewide.ts says at what). */
export const needsLook = (r: SurveyRow): boolean => !!toSettle(r);
/** The counts a state is judged by. `holes`: opens with nine or more. `whole`: the map alone gives the complete par and stroke index and says so. */
export function surveyCounts(rows: SurveyRow[]) {
  const n = (f: (r: SurveyRow) => any) => rows.filter(f).length;
  return { steps: stepCounts(rows), found: rows.length, named: n((r) => r.name), read: n((r) => r.st === "done"), left: n((r) => r.st === "todo" || (r.st === "failed" && r.tries < TRIES)), failed: n((r) => r.st === "failed"), holes: n((r) => (r.holes || 0) >= 9), some: n((r) => (r.holes || 0) > 0 && (r.holes || 0) < 9), none: n((r) => r.st === "done" && !r.holes), whole: n((r) => r.whole), complete: n((r) => r.geo === "complete"), layouts: n((r) => r.geo === "layouts"), partial: n((r) => r.geo === "partial"), needCard: n((r) => !r.card), needMap: n((r) => r.st === "done" && r.geo !== "complete" && !r.map), held: n((r) => r.held), twice: n((r) => r.twice), known: n((r) => r.cid), card: n((r) => r.card), confirmed: n((r) => r.conf),
    published: n((r) => r.cid && !r.draft && !r.off), gps: n((r) => r.card && r.map && !r.draft && !r.off), cards: n((r) => r.site === "card"), closed: n((r) => r.site === "closed"), moved: n((r) => r.moved && r.map), review: n(needsLook),
    mapped: n((r) => r.map || r.geo === "complete" || r.geo === "layouts"), verified: n((r) => r.conf && r.mapConf) }; // the four words of src/lib/courseReady.ts, each counted on its own: found, mapped, card (playable), verified
}
