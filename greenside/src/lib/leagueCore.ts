// P4 leagues — the PURE league computation module (no I/O, no DOM). Shared by the League Durable Object
// (authoritative results/standings served to every screen) and unit tests. Scoring is NOT re-implemented here:
// a member's event result is derived from the authoritative round state through golf.ts `computeStandings`
// (gross / net / stableford over the holes actually played) and `strokesOn` (handicap strokes per hole).
// This module only adds league rules on top: course handicap, flights, substitutes, weekly finish points
// (ties split), season totals and drop-worst-N.
import { computeStandings, strokesOn, type RoundState } from "./golf";

export type ScoringFormat = "net" | "gross" | "stableford";
export const SCORING_FORMATS: { id: ScoringFormat; label: string; help: string }[] = [
  { id: "net", label: "Net stroke", help: "Lowest net score to par wins the week" },
  { id: "gross", label: "Gross stroke", help: "Lowest gross score to par wins the week" },
  { id: "stableford", label: "Stableford", help: "Most net Stableford points wins the week" },
];
export type FlightMode = "none" | "bands" | "manual";
export interface FlightBand { name: string; max: number | null } // upper handicap-index limit (inclusive); null = no limit
// Handicaps & flights (season options; the defaults are what most weekly leagues do):
//   hcpBasis    "day"    (default) each week uses the golfer's index on the day of play (snapshotted by the week's lock)
//               "season" each golfer plays the whole season off the index locked at their FIRST week of the season
//                        (derived from that week's lock — re-locking the first week refreshes it for later weeks)
//   flightBasis "fixed"  (default) flights are set once for the season and stay put. With flights by handicap, until
//                        the season's first week locks flights simply follow each index (set-up phase); from then on
//                        the season stores each member's flight (`flightOf`) — the flight their first locked week
//                        recorded, or for a later joiner the band of their index — and it no longer drifts. The admin
//                        can move a golfer or re-flight everyone at any time (effective from the next unlocked week).
//               "weekly" flights by handicap are re-drawn each week from the handicap used that week
// Manual flights are always fixed (flightBasis does not apply). Past weeks never change: each week's lock holds it.
export type HcpBasis = "day" | "season";
export type FlightBasis = "fixed" | "weekly";

export interface Season {
  id: string; name: string;
  start: string; end: string;           // YYYY-MM-DD
  format: ScoringFormat;
  points: number[];                     // finish points: points[0] for 1st, ...
  participation: number;                // points for a counted finish below the table
  dropWorst: number;                    // drop each member's N lowest weekly point totals
  flightMode: FlightMode;
  bands: FlightBand[];                  // bands mode: ordered limits; manual mode: the flight names offered
  subsCount: boolean;                   // true: a substitute's finish earns points for the member
  hcpBasis?: HcpBasis;                  // absent = "day" (existing seasons)
  flightBasis?: FlightBasis;            // absent = "fixed"
  flightOf?: Record<string, string>;    // fixed flights by handicap: memberId -> flight (managed by the League DO)
  createdAt?: number;
}
export interface Member {
  id: string; name: string; accountId?: string | null;
  hcp: number | null;                   // handicap index used by the league
  hcpSource?: "gs2" | "league" | null;  // gs2 = the golfer's GS2 index at join; league = entered by the admin
  flight?: string | null;               // manual flight assignment
  joined?: number;
}
export interface EventCourse {
  id: string | null; name: string; where?: string; teeName?: string | null; layout?: string;
  holeNums: number[]; pars: (number | null)[] | null; si: (number | null)[] | null; yards: (number | null)[] | null;
  rating?: number | null; slope?: number | null;
}
export interface EventSub { memberId: string; name: string; hcp: number | null }
export interface EventResult {
  memberId: string; playedBy: string; isSub: boolean;
  hcpIndex: number | null; courseHcp: number; provisionalHcp: boolean;
  holeNums: number[]; pars: number[]; sis: number[]; yards: (number | null)[];
  scores: (number | null)[]; pops: number[];
  thru: number; holes: number; complete: boolean;
  gross: number; net: number; toParGross: number; toParNet: number; stableford: number;
  roundCode: string; courseName: string; teeName?: string | null; submittedAt: number; submittedBy?: string;
}
// Per-event lock (P4 owner decision): when an event's FIRST result is recorded, each member's handicap index and
// flight are snapshotted onto the event. That week's results, weekly leaderboard and contribution to the season
// standings are computed from the snapshot, so later roster edits (index changes, manual flight moves, members
// added or removed) never rewrite a past week. A member first recorded after the lock (e.g. added to the roster
// between groups) is added to the snapshot at that moment. Events without a lock (scheduled-only, or results
// recorded before locks existed) fall back to current roster values. The admin may re-lock from the current
// roster until the event is finalized; finalizing freezes the lock for good.
export interface LockedMember { name: string; hcp: number | null; flight: string }
export interface EventLock { at: number; by: "auto" | "admin"; members: Record<string, LockedMember> }
export interface LeagueEvent {
  id: string; seasonId: string; date: string; name?: string; holes: 9 | 18;
  course: EventCourse | null; subs: EventSub[]; results: Record<string, EventResult>;
  lock?: EventLock | null; finalizedAt?: number | null;
}

export const DEFAULT_POINTS = [10, 8, 6, 5, 4, 3, 2, 1];
export const DEFAULT_BANDS: FlightBand[] = [{ name: "A", max: 9.9 }, { name: "B", max: 18.9 }, { name: "C", max: null }];

export const normName = (s: string) => String(s || "").trim().replace(/\s+/g, " ").toLowerCase();
const r2 = (n: number) => Math.round(n * 100) / 100;
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// ---- validation / normalisation (server applies these to every admin write) ----
export function cleanSeason(raw: any, id: string): Season | { error: string } {
  const name = String(raw?.name || "").trim().slice(0, 60);
  if (!name) return { error: "Season name is required" };
  const start = String(raw?.start || ""), end = String(raw?.end || "");
  if (!DATE_RE.test(start) || !DATE_RE.test(end)) return { error: "Start and end dates are required" };
  if (end < start) return { error: "The season must end on or after its start date" };
  const format: ScoringFormat = (["net", "gross", "stableford"] as const).includes(raw?.format) ? raw.format : "net";
  const pts = (Array.isArray(raw?.points) ? raw.points : DEFAULT_POINTS).map(Number).filter((n: number) => Number.isFinite(n) && n >= 0 && n <= 1000).slice(0, 40);
  if (!pts.length) return { error: "Enter at least one finish-points value" };
  const participation = Math.max(0, Math.min(1000, Number(raw?.participation ?? 1) || 0));
  const dropWorst = Math.max(0, Math.min(20, Math.floor(Number(raw?.dropWorst) || 0)));
  const flightMode: FlightMode = (["none", "bands", "manual"] as const).includes(raw?.flightMode) ? raw.flightMode : "none";
  let bands: FlightBand[] = (Array.isArray(raw?.bands) ? raw.bands : DEFAULT_BANDS).map((b: any) => ({
    name: String(b?.name || "").trim().slice(0, 12),
    max: b?.max === null || b?.max === "" || b?.max === undefined ? null : Number(b.max),
  })).filter((b: FlightBand) => b.name && (b.max === null || Number.isFinite(b.max))).slice(0, 8);
  if (flightMode !== "none" && bands.length < 1) return { error: "Add at least one flight" };
  if (new Set(bands.map((b) => b.name.toLowerCase())).size !== bands.length) return { error: "Flight names must be unique" };
  const hcpBasis: HcpBasis = raw?.hcpBasis === "season" ? "season" : "day";
  const flightBasis: FlightBasis = raw?.flightBasis === "weekly" ? "weekly" : "fixed";
  return { id, name, start, end, format, points: pts, participation, dropWorst, flightMode, bands, subsCount: raw?.subsCount !== false, hcpBasis, flightBasis, createdAt: Number(raw?.createdAt) || Date.now() };
}
export function cleanHcp(v: any): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v); if (!Number.isFinite(n) || n < -10 || n > 54) return null;
  return Math.round(n * 10) / 10;
}
export function cleanCourse(c: any): EventCourse | null {
  if (!c || typeof c !== "object") return null;
  const name = String(c.name || "").trim().slice(0, 80); if (!name) return null;
  const holeNums = (Array.isArray(c.holeNums) ? c.holeNums : []).map(Number).filter((n: number) => Number.isInteger(n) && n >= 1 && n <= 36).slice(0, 18);
  const al = (a: any, ok: (n: number) => boolean) => Array.isArray(a) ? holeNums.map((_: number, i: number) => { const n = Number(a[i]); return a[i] != null && ok(n) ? n : null; }) : null;
  return {
    id: c.id ? String(c.id).slice(0, 64) : null, name, where: c.where ? String(c.where).slice(0, 80) : undefined,
    teeName: c.teeName ? String(c.teeName).slice(0, 30) : null, layout: c.layout ? String(c.layout).slice(0, 10) : undefined,
    holeNums, pars: al(c.pars, (n) => Number.isInteger(n) && n >= 2 && n <= 7), si: al(c.si, (n) => Number.isInteger(n) && n >= 1 && n <= 18),
    yards: al(c.yards, (n) => n > 0 && n < 1000),
    rating: Number.isFinite(Number(c.rating)) && c.rating != null ? Number(c.rating) : null,
    slope: Number.isFinite(Number(c.slope)) && c.slope != null ? Number(c.slope) : null,
  };
}

// ---- handicaps ----
// Course handicap from a handicap index. With an 18-hole rating + slope for the chosen tee (only offered by the
// shared CoursePicker for a full 18 or a natively-rated nine), apply the WHS formula; otherwise the index is used
// directly (par-normalised, same basis as the GS2 estimated index). Plus handicaps are treated as scratch because
// golf.ts `strokesOn` allocates received strokes only. Over a nine, the 18-hole course handicap is applied against
// that nine's real stroke indexes, which allocates about half the strokes — the same allocation golf.ts uses.
export function courseHandicap(index: number | null, course: EventCourse | null, pars: number[]): number {
  if (index == null || !Number.isFinite(index)) return 0;
  let ch = index;
  if (course && course.rating != null && course.slope != null && pars.length === 18) {
    const par = pars.reduce((a, b) => a + b, 0);
    ch = index * (course.slope / 113) + (course.rating - par);
  }
  return Math.max(0, Math.round(ch));
}

// ---- results from an authoritative round ----
// `state` is the GolfRound state served by the round's Durable Object; `playerId` is the round player whose
// card becomes this member's result. Totals come from golf.ts computeStandings with the league's handicap.
export function resultFromRound(state: RoundState & { courseName?: string; teeName?: string }, playerId: string, o: {
  memberId: string; playedBy: string; isSub: boolean; hcpIndex: number | null; eventHoles: number; event?: LeagueEvent | null; now?: number; submittedBy?: string;
}): EventResult | null {
  const p = (state.players || []).find((x) => x.id === playerId); if (!p) return null;
  const course = [...(state.course || [])].sort((a, b) => a.num - b.num);
  if (!course.length) return null;
  const pars = course.map((h) => h.par), sis = course.map((h) => h.si);
  // No league index → fall back to the handicap on the round card (flagged provisional).
  const provisionalHcp = o.hcpIndex == null;
  const ch = provisionalHcp ? Math.max(0, Math.round(Number(p.hcp) || 0)) : courseHandicap(o.hcpIndex, o.event?.course || null, pars);
  const copy: RoundState = { ...state, handicapMode: "perHole", players: [{ ...p, hcp: ch, hcpSet: true }] } as RoundState;
  const row = computeStandings(copy, "net")[0];
  const sc = (state.scores || {})[playerId] || {};
  const scores = course.map((h) => (typeof sc[h.num] === "number" ? sc[h.num] : null));
  const thru = scores.filter((v) => v != null).length;
  return {
    memberId: o.memberId, playedBy: o.playedBy, isSub: o.isSub, hcpIndex: o.hcpIndex, courseHcp: ch, provisionalHcp,
    holeNums: course.map((h) => h.num), pars, sis, yards: course.map((h) => (typeof h.yards === "number" ? h.yards : null)),
    scores, pops: course.map((h) => strokesOn(ch, h.si)),
    thru, holes: course.length, complete: thru === course.length && course.length === o.eventHoles,
    gross: row.gross, net: row.net, toParGross: row.toParGross, toParNet: row.toParNet, stableford: row.points,
    roundCode: String(state.code || ""), courseName: String(state.courseName || ""), teeName: state.teeName || null,
    submittedAt: o.now ?? Date.now(), submittedBy: o.submittedBy,
  };
}

// ---- handicap & flight basis ----
export const hcpBasisOf = (s: Pick<Season, "hcpBasis">): HcpBasis => (s.hcpBasis === "season" ? "season" : "day");
export const flightBasisOf = (s: Pick<Season, "flightBasis" | "flightMode">): FlightBasis => (s.flightMode === "bands" && s.flightBasis === "weekly" ? "weekly" : "fixed");
const evOrder = (a: LeagueEvent, b: LeagueEvent) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id);
// The index a member plays off for an event (or, with ev = null, for the next unlocked week). "day": the current
// roster index. "season": the index locked for them at their first locked week of the season BEFORE `ev`.
export function seasonIndexes(season: Season, events: LeagueEvent[], members: Member[], ev: LeagueEvent | null = null): Record<string, number | null> {
  const out: Record<string, number | null> = {};
  members.forEach((m) => (out[m.id] = m.hcp ?? null));
  if (hcpBasisOf(season) !== "season") return out;
  const prior = events.filter((e) => e.seasonId === season.id && e.lock && (!ev || evOrder(e, ev) < 0)).sort(evOrder);
  const seen = new Set<string>();
  for (const e of prior) for (const [id, lm] of Object.entries(e.lock!.members)) if (!seen.has(id) && id in out) { seen.add(id); out[id] = lm.hcp; }
  return out;
}
export function bandFor(season: Season, hcp: number | null): string {
  const bands = [...season.bands].sort((a, b) => (a.max == null ? 1 : b.max == null ? -1 : a.max - b.max));
  const b = hcp == null ? bands[bands.length - 1] : bands.find((x) => x.max == null || hcp <= x.max) || bands[bands.length - 1];
  return b.name;
}

// ---- flights ----
// Returns memberId -> flight name ("" when the season has no flights). `hcps` = the indexes in play (defaults to
// the roster's); only re-drawn ("weekly") flights by handicap use them.
export function assignFlights(members: Member[], season: Season, hcps?: Record<string, number | null>): Record<string, string> {
  const out: Record<string, string> = {};
  if (season.flightMode === "none" || !season.bands.length) { members.forEach((m) => (out[m.id] = "")); return out; }
  const names = season.bands.map((b) => b.name);
  if (season.flightMode === "manual") {
    members.forEach((m) => (out[m.id] = m.flight && names.includes(m.flight) ? m.flight : names[0]));
    return out;
  }
  const fixed = flightBasisOf(season) === "fixed";
  members.forEach((m) => {
    const f = fixed ? season.flightOf?.[m.id] : undefined;
    out[m.id] = f && names.includes(f) ? f : bandFor(season, hcps && m.id in hcps ? hcps[m.id] : m.hcp ?? null);
  });
  return out;
}
// Fixed flights by handicap: once the season has a locked week, give every member without a valid stored flight
// one — the flight recorded at their first locked week of the season (so the season keeps the flights it was
// played in, incl. seasons saved before this option existed), else the band of the index they play off.
// Returns the new map, or null when nothing changed.
export function seedFlights(season: Season, members: Member[], events: LeagueEvent[]): Record<string, string> | null {
  if (season.flightMode !== "bands" || flightBasisOf(season) !== "fixed" || !season.bands.length) return null;
  const locked = events.filter((e) => e.seasonId === season.id && e.lock).sort(evOrder);
  if (!locked.length) return null;
  const names = season.bands.map((b) => b.name); const cur = season.flightOf || {};
  const need = members.filter((m) => !(cur[m.id] && names.includes(cur[m.id])));
  if (!need.length) return null;
  const out = { ...cur }; const hcps = seasonIndexes(season, events, members);
  for (const m of need) {
    const lf = locked.map((e) => e.lock!.members[m.id]?.flight).find((f) => f && names.includes(f));
    out[m.id] = lf || bandFor(season, hcps[m.id]);
  }
  return out;
}
// Re-flight everyone from the index they play off now (admin action; locked weeks keep their flights).
export function reflightAll(season: Season, members: Member[], events: LeagueEvent[]): Record<string, string> {
  const hcps = seasonIndexes(season, events, members); const out: Record<string, string> = {};
  members.forEach((m) => (out[m.id] = bandFor(season, hcps[m.id])));
  return out;
}
export function flightOrder(season: Season): string[] {
  if (season.flightMode === "none" || !season.bands.length) return [""];
  if (season.flightMode === "manual") return season.bands.map((b) => b.name);
  return [...season.bands].sort((a, b) => (a.max == null ? 1 : b.max == null ? -1 : a.max - b.max)).map((b) => b.name);
}

// ---- weekly points ----
// Tied finishers share the points for the places they occupy (e.g. two tied for 2nd with 8 and 6 → 7 each).
export function splitPoints(season: Pick<Season, "points" | "participation">, pos0: number, count: number): number {
  let s = 0; for (let i = pos0; i < pos0 + count; i++) s += i < season.points.length ? season.points[i] : season.participation;
  return r2(s / count);
}
export const scoreValue = (r: EventResult, f: ScoringFormat) => (f === "gross" ? r.toParGross : f === "stableford" ? r.stableford : r.toParNet);
const better = (f: ScoringFormat) => (a: number, b: number) => (f === "stableford" ? b - a : a - b);
export function fmtScore(r: EventResult, f: ScoringFormat): string {
  if (f === "stableford") return `${r.stableford} pts`;
  const v = f === "gross" ? r.toParGross : r.toParNet;
  return v === 0 ? "E" : v > 0 ? `+${v}` : `${v}`;
}

export interface BoardRow {
  memberId: string; name: string; playedBy: string; isSub: boolean; counted: boolean; note?: string;
  pos: string; place: number | null; value: number | null; display: string; gross: number; net: number; points: number; thru: number; holes: number;
}
export interface FlightBoard { flight: string; rows: BoardRow[] }

// ---- event locks ----
export function lockedMember(m: Member, flights: Record<string, string>, hcps?: Record<string, number | null>): LockedMember {
  return { name: m.name, hcp: hcps && m.id in hcps ? hcps[m.id] : m.hcp ?? null, flight: flights[m.id] ?? "" };
}
// The indexes + flights a week locks with, per the season's handicap/flight basis.
export function weekBasis(season: Season, events: LeagueEvent[], members: Member[], ev: LeagueEvent | null): { hcps: Record<string, number | null>; flights: Record<string, string> } {
  const hcps = seasonIndexes(season, events, members, ev);
  return { hcps, flights: assignFlights(members, season, hcps) };
}
export function takeLock(members: Member[], season: Season, by: "auto" | "admin", now = Date.now(), events: LeagueEvent[] = [], ev: LeagueEvent | null = null): EventLock {
  const { hcps, flights } = weekBasis(season, events, members, ev); const out: Record<string, LockedMember> = {};
  members.forEach((m) => (out[m.id] = lockedMember(m, flights, hcps)));
  return { at: now, by, members: out };
}
// The member basis a week is computed from: the lock where it has an entry, the current roster otherwise.
// Names follow the current roster (identity, not scoring); a member removed after the lock keeps the locked name
// so the week still shows them. A locked flight is honoured while the season still offers that flight — changing
// the season's flight STRUCTURE (mode or flight names) is a rules edit that re-flights every week.
export function eventBasis(ev: LeagueEvent, season: Season, members: Member[], flights: Record<string, string>): { byId: Record<string, { id: string; name: string; hcp: number | null }>; flights: Record<string, string> } {
  const byId: Record<string, { id: string; name: string; hcp: number | null }> = {}; const fl: Record<string, string> = {};
  members.forEach((m) => { byId[m.id] = { id: m.id, name: m.name, hcp: m.hcp ?? null }; fl[m.id] = flights[m.id] ?? ""; });
  const valid = new Set(flightOrder(season));
  for (const [id, lm] of Object.entries(ev.lock?.members || {})) {
    byId[id] = { id, name: byId[id]?.name ?? lm.name, hcp: lm.hcp };
    if (valid.has(lm.flight)) fl[id] = lm.flight; else if (!(id in fl)) fl[id] = flightOrder(season)[flightOrder(season).length - 1];
  }
  return { byId, flights: fl };
}
// Re-score a stored result against a different handicap index (admin re-lock), from its stored per-hole card —
// through the same golf.ts path as a fresh submission.
export function rescoreResult(r: EventResult, hcpIndex: number | null, ev: LeagueEvent): EventResult | null {
  const course = r.holeNums.map((num, i) => ({ num, par: r.pars[i], si: r.sis[i], yards: r.yards[i] ?? undefined }));
  const sc: Record<number, number> = {}; r.holeNums.forEach((n, i) => { if (typeof r.scores[i] === "number") sc[n] = r.scores[i] as number; });
  const st = { code: r.roundCode, name: "", formats: { net: true }, handicapMode: "perHole", players: [{ id: "x", name: r.playedBy, hcp: r.courseHcp }], course, scores: { x: sc }, createdAt: 0, courseName: r.courseName, teeName: r.teeName } as any;
  return resultFromRound(st, "x", { memberId: r.memberId, playedBy: r.playedBy, isSub: r.isSub, hcpIndex, eventHoles: ev.holes, event: ev, now: r.submittedAt, submittedBy: r.submittedBy });
}

export function eventLeaderboard(ev: LeagueEvent, season: Season, members: Member[], currentFlights: Record<string, string>): FlightBoard[] {
  const { byId, flights } = eventBasis(ev, season, members, currentFlights);
  const groups: Record<string, EventResult[]> = {};
  Object.values(ev.results || {}).forEach((r) => {
    if (!byId[r.memberId]) return;               // removed member
    const f = flights[r.memberId] ?? ""; (groups[f] = groups[f] || []).push(r);
  });
  const cmp = better(season.format);
  return flightOrder(season).filter((f) => groups[f]?.length).map((flight) => {
    const all = groups[flight];
    const counted = all.filter((r) => r.complete && (!r.isSub || season.subsCount)).sort((a, b) => cmp(scoreValue(a, season.format), scoreValue(b, season.format)) || a.gross - b.gross);
    const rows: BoardRow[] = [];
    for (let i = 0; i < counted.length;) {
      const v = scoreValue(counted[i], season.format);
      let j = i; while (j < counted.length && scoreValue(counted[j], season.format) === v) j++;
      const pts = splitPoints(season, i, j - i);
      for (let k = i; k < j; k++) {
        const r = counted[k];
        rows.push({ memberId: r.memberId, name: byId[r.memberId].name, playedBy: r.playedBy, isSub: r.isSub, counted: true,
          pos: (j - i > 1 ? "T" : "") + (i + 1), place: i + 1, value: v, display: fmtScore(r, season.format), gross: r.gross, net: r.net, points: pts, thru: r.thru, holes: r.holes });
      }
      i = j;
    }
    all.filter((r) => !counted.includes(r)).forEach((r) => rows.push({
      memberId: r.memberId, name: byId[r.memberId].name, playedBy: r.playedBy, isSub: r.isSub, counted: false,
      note: !r.complete ? `Thru ${r.thru} of ${ev.holes}` : "Substitute — not counted",
      pos: "–", place: null, value: r.complete ? scoreValue(r, season.format) : null, display: r.complete ? fmtScore(r, season.format) : `Thru ${r.thru}`,
      gross: r.gross, net: r.net, points: 0, thru: r.thru, holes: r.holes,
    }));
    return { flight, rows };
  });
}

// ---- season standings ----
export interface StandingRow {
  memberId: string; name: string; hcp: number | null; pos: string; place: number;
  total: number; played: number; perEvent: { eventId: string; points: number; played: boolean; dropped: boolean }[];
  droppedPoints: number;
}
export interface FlightStandings { flight: string; rows: StandingRow[] }

export function seasonStandings(season: Season, events: LeagueEvent[], members: Member[], flights: Record<string, string>): { scoredEvents: string[]; flights: FlightStandings[] } {
  const evs = events.filter((e) => e.seasonId === season.id).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const boards: Record<string, Record<string, number>> = {}; const scored: string[] = [];
  for (const e of evs) {
    const pts: Record<string, number> = {}; let any = false;
    eventLeaderboard(e, season, members, flights).forEach((fb) => fb.rows.forEach((r) => { if (r.counted) { pts[r.memberId] = r.points; any = true; } }));
    if (any) { scored.push(e.id); boards[e.id] = pts; }
  }
  // Drop the N lowest weekly totals (a missed week counts as 0, so it is dropped first) while keeping at least one.
  const drop = scored.length ? Math.min(season.dropWorst, scored.length - 1) : 0;
  const rows: (StandingRow & { flight: string })[] = members.map((m) => {
    const per = scored.map((id) => ({ eventId: id, points: boards[id][m.id] ?? 0, played: boards[id][m.id] != null, dropped: false }));
    const order = per.map((p, i) => ({ p, i })).sort((a, b) => a.p.points - b.p.points || Number(a.p.played) - Number(b.p.played) || b.i - a.i);
    order.slice(0, drop).forEach((o) => (o.p.dropped = true));
    const total = r2(per.filter((p) => !p.dropped).reduce((s, p) => s + p.points, 0));
    const droppedPoints = r2(per.filter((p) => p.dropped).reduce((s, p) => s + p.points, 0));
    return { memberId: m.id, name: m.name, hcp: m.hcp, pos: "", place: 0, total, played: per.filter((p) => p.played).length, perEvent: per, droppedPoints, flight: flights[m.id] ?? "" };
  });
  const out = flightOrder(season).map((flight) => {
    const fr = rows.filter((r) => r.flight === flight).sort((a, b) => b.total - a.total || b.played - a.played || a.name.localeCompare(b.name));
    for (let i = 0; i < fr.length;) {
      let j = i; while (j < fr.length && fr[j].total === fr[i].total) j++;
      for (let k = i; k < j; k++) { fr[k].place = i + 1; fr[k].pos = (j - i > 1 ? "T" : "") + (i + 1); }
      i = j;
    }
    return { flight, rows: fr.map(({ flight: _f, ...r }) => r) };
  }).filter((f) => f.rows.length);
  return { scoredEvents: scored, flights: out };
}

// ---- matching a round's players to the league for one event ----
// A round player matches a member by name; an event substitute's name maps to the member they replace.
export function matchPlayers(players: { id: string; name: string }[], members: Member[], subs: EventSub[]): { playerId: string; memberId: string; isSub: boolean; playedBy: string }[] {
  const byName: Record<string, Member> = {}; members.forEach((m) => (byName[normName(m.name)] = m));
  const subBy: Record<string, EventSub> = {}; subs.forEach((s) => (subBy[normName(s.name)] = s));
  const out: { playerId: string; memberId: string; isSub: boolean; playedBy: string }[] = []; const used = new Set<string>();
  for (const p of players) {
    const k = normName(p.name);
    const s = subBy[k];
    if (s && !used.has(s.memberId)) { out.push({ playerId: p.id, memberId: s.memberId, isSub: true, playedBy: p.name }); used.add(s.memberId); continue; }
    const m = byName[k];
    // A member who has a substitute this week is not also credited with their own card.
    if (m && !used.has(m.id) && !subs.some((x) => x.memberId === m.id)) { out.push({ playerId: p.id, memberId: m.id, isSub: false, playedBy: p.name }); used.add(m.id); }
  }
  return out;
}
