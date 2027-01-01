// [P13-NAV] What the Course Management dashboard says, worked out from reads the console already makes: the board
// (/api/org/:id/board), the club (/get) and its competitions (/competitions). Pure, so it is tested without a browser
// (worker/p13_cmdash_test.mjs). Rules:
//   - null is "not known" and is never shown as 0; 0 is shown only when the server answered and there is none.
//   - Location sharing is counted only among groups whose location the club may see (its own events). A round a golfer
//     shares with the club for pace carries no location, so it is never counted as "not sharing".
//   - Average pace needs enough play: at least PACE_MIN_GROUPS groups past PACE_MIN_HOLES holes with a real start.
import type { PaceSource } from "./pace";

export const PACE_MIN_GROUPS = 2, PACE_MIN_HOLES = 3;
export type CourseNow = {
  groups: number | null; golfers: number | null;
  sharing: { n: number; of: number } | null;     // null: not known, or no group whose location the club may see
  paceMin: number | null; paceGroups: number;     // average 18-hole round time in minutes, and from how many groups
  running: { src: PaceSource; groups: number }[]; // formats on the course now, busiest first
};
export const NOTHING_KNOWN: CourseNow = { groups: null, golfers: null, sharing: null, paceMin: null, paceGroups: 0, running: [] };

type PaceG = { key: string; status: string; progress: number; elapsedMin: number | null; expectedMin: number | null };
type BoardG = { key: string; paceOnly?: boolean; sharingCount: number };
const OUT = new Set(["ahead", "onpace", "behind", "wellbehind", "unknown"]); // started and not finished (as fieldCounts)

export function courseNow(intel: any, groups: BoardG[], pace: PaceG[], targetMin18: number): CourseNow {
  if (!intel || !intel.counts) return NOTHING_KNOWN;
  const c = intel.counts, st = new Map(pace.map((p) => [p.key, p]));
  const seeable = groups.filter((g) => !g.paceOnly && OUT.has(st.get(g.key)?.status || ""));
  const times = pace.filter((p) => OUT.has(p.status) && p.status !== "unknown" && p.progress >= PACE_MIN_HOLES && p.elapsedMin != null && p.expectedMin != null && p.expectedMin > 0)
    .map((p) => (targetMin18 * p.elapsedMin!) / p.expectedMin!);
  const running = Object.entries<any>(c.bySource || {}).map(([src, x]) => ({ src: src as PaceSource, groups: Number(x?.groups) || 0 })).filter((x) => x.groups > 0).sort((a, b) => b.groups - a.groups);
  return {
    groups: Number(c.groups) || 0, golfers: Number(c.golfers) || 0,
    sharing: seeable.length ? { n: seeable.filter((g) => g.sharingCount > 0).length, of: seeable.length } : null,
    paceMin: times.length >= PACE_MIN_GROUPS ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : null, paceGroups: times.length,
    running,
  };
}

export type EventType = "outing" | "tournament" | "league" | "cup";
export type Coming = { type: EventType; code: string; name: string; at: number | null; day: string | null; tz?: string; note?: string };
type OrgEv = { type: string; code: string; name: string; startsAt?: number | null; tz?: string };
type Comp = { type: "league" | "cup"; code: string; name: string; summary: any };

export const localDay = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const dayMs = (d: string) => new Date(d + "T00:00:00").getTime();

/** Everything ahead, across the four formats, soonest first. Today counts as ahead. A Cup has no date of its own: one that
 *  is ready to play is listed last, without a made-up date. */
export function comingUp(events: OrgEv[], comps: Comp[], now: number): Coming[] {
  const today = localDay(now), from = dayMs(today), out: Coming[] = [];
  for (const e of events) if ((e.type === "outing" || e.type === "tournament") && Number(e.startsAt) >= from) out.push({ type: e.type, code: e.code, name: e.name || e.code, at: Number(e.startsAt), day: null, tz: e.tz });
  for (const c of comps) {
    if (c.type === "league" && c.summary?.next?.date >= today) out.push({ type: "league", code: c.code, name: c.name || c.code, at: null, day: c.summary.next.date, note: c.summary.next.name || undefined });
    if (c.type === "cup" && c.summary?.phase === "ready") out.push({ type: "cup", code: c.code, name: c.name || c.code, at: null, day: null, note: "Ready to play" });
  }
  const key = (x: Coming) => (x.at ?? (x.day ? dayMs(x.day) : Infinity));
  return out.sort((a, b) => { const d = key(a) - key(b); return Number.isFinite(d) ? d : key(a) === key(b) ? 0 : key(a) < key(b) ? -1 : 1; });
}
/** The next date of one format, for its card ("" when nothing is dated). */
export const nextOf = (list: Coming[], type: EventType) => list.find((x) => x.type === type && (x.at != null || x.day)) || null;

export function whenText(c: Pick<Coming, "at" | "day" | "tz"> & { dayOnly?: boolean }, now: number): string {
  const d = c.at != null ? new Date(c.at) : c.day ? new Date(c.day + "T12:00:00") : null; if (!d) return "";
  const zone = c.at != null && c.tz ? { timeZone: c.tz } : {};
  const fmt = (o: Intl.DateTimeFormatOptions, x = d) => { try { return x.toLocaleString([], { ...o, ...zone }); } catch { return x.toLocaleString([], o); } };
  const day: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric" };
  const label = fmt(day) === fmt(day, new Date(now)) ? "Today" : fmt(day);
  return c.at != null && !c.dayOnly ? `${label}, ${fmt({ hour: "numeric", minute: "2-digit" })}` : label;
}

export type Todo = { key: string; text: string; sub: string; type: "live" | "league" | "cup"; code?: string };
/** What needs a person: groups to visit on the course, then club events that cannot be played yet. */
export function toDo(attention: number, comps: Comp[], canEvents: boolean): Todo[] {
  const out: Todo[] = [];
  if (attention > 0) out.push({ key: "pace", type: "live", text: `${attention} ${attention === 1 ? "group needs" : "groups need"} attention`, sub: "Behind pace on the course" });
  if (canEvents) for (const c of comps) {
    const s = c.summary; if (!s) continue;
    const sub = c.type === "league" ? (!s.seasons ? "Set up the first season" : !s.members ? "Add the roster" : !s.events ? "Schedule the weekly events" : "")
      : s.phase === "setup" ? "Add golfers to the roster" : s.phase === "roster" ? "Build sessions and pairings" : "";
    if (sub) out.push({ key: c.type + c.code, type: c.type, code: c.code, text: c.name || c.code, sub });
  }
  return out;
}
