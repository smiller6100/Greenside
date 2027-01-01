// [P15-LIVE] What Course Management's Live Course draws, worked out once from the club's board (/api/org/:id/board): the
// groups out now (src/lib/liveNow.ts), their pace, and where each may be placed. The map, the list, the attention list,
// the leaderboard, the filters and every count read THIS, so they always agree. PURE: no fetch, no clock, no React.
import { computeStandings, computeTeams, fmtToPar } from "./golf";
import { fixAgeMs, isFreshFix, normSource, roundPaceInputs, SOURCE_LABEL, type PaceGroupIn, type PaceSettings, type Sighting } from "./pace";
import { fieldGroupRows, resolveFacilities } from "./paceField";
import { livePace } from "./liveNow";

export const FRESH_MS = 45_000;           // an older location is not "live"
export const LAST_SEEN_MS = 10 * 60_000;  // how long a last known place is still drawn (greyed) before the scoring hole says more
type LL = [number, number];
export type LiveCourseRef = { key: string; name: string; lat: number; lng: number; courseId: string | null; round: any };
export type LiveBoard = { groups: any[]; waiting: any[]; bottlenecks: any[]; paceGroups: any[]; rounds: any[]; courses: LiveCourseRef[]; events: { code: string; name: string; src: string }[] };

// How an event is ranked, and the figure shown beside each name: the SAME figure it is ranked by.
const FORMAT: Record<string, string> = { net: "Net", gross: "Gross", stableford: "Stableford", chicago: "Chicago" };
function score(rnd: any): { fmt: string; label: string; text: (s: any) => string } {
  const st = rnd?.state || {}; let fmt = Object.keys(FORMAT).find((f) => st.formats?.[f]) || "net"; if (fmt === "net" && st.handicapMode === "gross") fmt = "gross";
  return { fmt, label: FORMAT[fmt], text: (s) => (fmt === "stableford" ? `${s.points} pts` : fmt === "chicago" ? (s.chicago > 0 ? `+${s.chicago}` : String(s.chicago)) : fmtToPar(fmt === "gross" ? s.toParGross : s.toParNet)) };
}

export function buildLiveBoard(rounds0: any[], settings: PaceSettings, now: number, tvMap: Record<string, number> = {}, seen: Record<string, Sighting> = {}): LiveBoard {
  const rounds = resolveFacilities(rounds0) as any[]; const raw: any[] = [], ins: PaceGroupIn[] = []; const roundOf = new Map<string, any>();
  for (const rnd of rounds) {
    const st = rnd.state || {}, pos: Record<string, any> = rnd.positions || {}, sc = score(rnd);
    const byId: Record<string, any> = rnd.paceOnly ? {} : Object.fromEntries(computeStandings(st, sc.fmt).map((s: any) => [s.id, s]));
    const src = normSource(rnd.src);
    const rows = fieldGroupRows(rnd).map((r: any) => {
      let fix: any = null; // the group's newest location with coordinates and a usable time
      for (const p of r.members) { const f = pos[p.id]; if (f && isFinite(f.lat) && isFinite(f.lng) && fixAgeMs(f, now) != null && (!fix || Number(f.ts) > Number(fix.ts))) fix = f; }
      const s0 = seen[r.key];
      const row = {
        key: r.key, groupId: r.groupId, label: r.label, thru: r.thru, done: r.done, holes: r.holes, total: r.members.length,
        gps: fix ? { hole: Number(fix.hole) || 0, ts: Number(fix.ts) || 0, acc: fix.acc ?? null } : r.gps,
        seen: s0 ? { hole: Number(s0.hole), at: Number(s0.at), out: s0.out, in: s0.in } : null,
        fix, live: !!fix && isFreshFix(fix, now, FRESH_MS), ageMs: fix ? fixAgeMs(fix, now) : null, acc: fix && isFinite(fix.acc) ? fix.acc : null,
        sharingCount: r.members.filter((p: any) => isFreshFix(pos[p.id], now, FRESH_MS)).length,
        // names and scores exist only for the club's own events; a group shared for pace has neither
        roster: rnd.paceOnly ? [] : r.members.map((p: any) => { const f = pos[p.id], s = byId[p.id], fresh = isFreshFix(f, now, FRESH_MS);
          return { id: p.id, name: p.name, share: fresh ? "sharing" : f ? "stale" : "off", fix: fresh ? f : null, score: s && s.thru ? sc.text(s) : "" }; }),
        eventCode: rnd.code, eventName: r.eventName, src, srcLabel: SOURCE_LABEL[src], paceOnly: !!rnd.paceOnly, simulated: !!rnd.simulated, courseKey: rnd.facility, tvNo: tvMap[r.key] ?? null,
      };
      roundOf.set(r.key, rnd); return row;
    });
    ins.push(...roundPaceInputs(rnd, rows, settings, now)); raw.push(...rows);
  }
  const f = livePace(ins, (k) => roundOf.get(k), now, settings, seen), byKey = new Map(raw.map((r) => [r.key, r]));
  const row = (p: any) => ({ ...byKey.get(p.key), pace: p, curHole: p.curHole || 0, quietMin: f.quiet[p.key] ?? null });
  const groups = f.groups.map(row), waiting = f.waiting.map(row);
  const at = (list: any[]) => new Set(list.map((g) => g.eventCode));
  const out = at(groups), due = at(waiting);
  const courses = new Map<string, LiveCourseRef>();
  for (const pass of [out, due]) for (const r of rounds) if (pass.has(r.code) && r.state && isFinite(r.state.lat) && isFinite(r.state.lng) && !courses.has(r.facility)) courses.set(r.facility, { key: r.facility, name: r.state.courseName || "", lat: r.state.lat, lng: r.state.lng, courseId: r.state.courseId || null, round: r });
  const events: LiveBoard["events"] = [];
  for (const g of groups) if (g.src !== "everyday" && !events.some((e) => e.code === g.eventCode)) events.push({ code: g.eventCode, name: g.eventName, src: g.src });
  return { groups, waiting, bottlenecks: f.bottlenecks, paceGroups: f.groups, rounds: rounds.filter((r) => out.has(r.code)), courses: [...courses.values()], events };
}

export type LiveFilter = { course?: string; event?: string; location?: "all" | "on" | "off" }; // event: "all", "everyday" or an event's code
/** One filter for every view, so a filtered map, list, alert and leaderboard show the same groups. */
export function filterBoard(b: LiveBoard, f: LiveFilter): LiveBoard {
  const keep = (g: any) => (!f.course || g.courseKey === f.course) && (!f.event || f.event === "all" || (f.event === "everyday" ? g.src === "everyday" : g.eventCode === f.event)) && (!f.location || f.location === "all" || (f.location === "on") === g.sharingCount > 0);
  const groups = b.groups.filter(keep), waiting = b.waiting.filter(keep), keys = new Set(groups.map((g) => g.key)), codes = new Set(groups.map((g) => g.eventCode));
  return { ...b, groups, waiting, paceGroups: b.paceGroups.filter((p) => keys.has(p.key)), bottlenecks: b.bottlenecks.filter((x) => x.groups.some((k: string) => keys.has(k))), rounds: b.rounds.filter((r) => codes.has(r.code)), events: b.events.filter((e) => codes.has(e.code)) };
}
export const liveCounts = (b: LiveBoard) => ({ groups: b.groups.length, golfers: b.groups.reduce((n, g) => n + g.total, 0), events: new Set(b.groups.filter((g) => g.src !== "everyday").map((g) => g.eventCode)).size, waiting: b.waiting.length });

// ---- where a group may be drawn ----
export type Place = { key: string; lat: number; lng: number; hole?: number; how: "live" | "last" | "hole" };
type Geo = { line: LL[] };
const mid = (line: LL[], f: number): LL => {
  if (line.length === 1) return line[0];
  const kx = Math.cos((line[0][0] * Math.PI) / 180), seg = line.slice(1).map((p, i) => Math.hypot(p[0] - line[i][0], (p[1] - line[i][1]) * kx)); let want = seg.reduce((a, b) => a + b, 0) * f;
  for (let i = 0; i < seg.length; i++) { if (want <= seg[i] || i === seg.length - 1) { const t = seg[i] ? Math.min(1, want / seg[i]) : 0; return [line[i][0] + (line[i + 1][0] - line[i][0]) * t, line[i][1] + (line[i + 1][1] - line[i][1]) * t]; } want -= seg[i]; }
  return line[line.length - 1];
};
/** A golfer's shared location while it is fresh; then, for a few minutes, the last known place; otherwise the hole the
 *  group is playing according to its scores (an estimate, and drawn as one). A group with none of these is not placed. */
export function placeGroups(groups: any[], hole: (n: number) => Geo | null, inside: (lat: number, lng: number) => boolean = () => true): Place[] {
  const out: Place[] = [], est = new Map<number, any[]>();
  for (const g of groups) {
    const near = g.fix && inside(g.fix.lat, g.fix.lng);
    if (near && g.live) out.push({ key: g.key, lat: g.fix.lat, lng: g.fix.lng, hole: g.curHole || undefined, how: "live" });
    else if (near && g.ageMs != null && g.ageMs <= LAST_SEEN_MS) out.push({ key: g.key, lat: g.fix.lat, lng: g.fix.lng, hole: g.curHole || undefined, how: "last" });
    else if (g.curHole > 0 && hole(g.curHole)?.line.length) est.set(g.curHole, [...(est.get(g.curHole) || []), g]);
  }
  for (const [n, list] of est) list.forEach((g, i) => { const p = mid(hole(n)!.line, list.length === 1 ? 0.5 : 0.25 + (0.5 * i) / (list.length - 1)); out.push({ key: g.key, lat: p[0], lng: p[1], hole: n, how: "hole" }); });
  return out;
}
/** Is a round's ground the ground this drawing shows? (A test club's drawing is always its test course.) */
export const drawingCovers = (bounds: [number, number, number, number] | null | undefined, lat: number, lng: number, pad = 0.01) => !bounds || (lat >= bounds[0] - pad && lng >= bounds[1] - pad * 1.4 && lat <= bounds[2] + pad && lng <= bounds[3] + pad * 1.4);

// ---- leaderboards: one per event being played, never different ways of scoring in one list ----
export type LiveBoardRow = { id: string; name: string; thru: number; text: string; pos: string };
export function liveLeaderboards(b: LiveBoard, max = 10): { code: string; name: string; src: string; format: string; rows: LiveBoardRow[] }[] {
  return b.rounds.filter((r) => !r.paceOnly).map((r) => {
    const base = { code: r.code, name: r.name || r.code, src: normSource(r.src) }, st = r.state || {};
    const rank = (rows: Omit<LiveBoardRow, "pos">[]) => rows.slice(0, max).map((x) => { const t = rows.filter((y) => y.text === x.text).length > 1; return { ...x, pos: `${t ? "T" : ""}${rows.findIndex((y) => y.text === x.text) + 1}` }; });
    if (st.teamMode === "scramble") return { ...base, format: "Team scramble", rows: rank(computeTeams(st).filter((t: any) => t.thru > 0).map((t: any) => ({ id: "t" + t.group, name: st.groupNames?.[t.group] || `Team ${t.group}`, thru: t.thru, text: fmtToPar(t.toPar) }))) };
    const sc = score(r); return { ...base, format: sc.label, rows: rank(computeStandings(st, sc.fmt).filter((s: any) => s.thru > 0).map((s: any) => ({ id: s.id, name: s.name, thru: s.thru, text: sc.text(s) }))) };
  });
}
