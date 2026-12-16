// Tournaments (T0 + T1) — the shared, PURE competition-rules layer. No DOM, no storage, no network: the
// GolfRound Durable Object (worker/tournament.ts) and the tournament screens import the SAME functions, so the
// server's official result and the golfer's live board can never disagree. Golf math is reused, never forked:
// strokes received come from golf.ts `strokesOn` (the everyday engine), course handicap from leagueCore
// `courseHandicap` (WHS index x slope/113 + rating - par), so a tournament round reads exactly like the same
// round played casually or in a league.
//
// See docs/GSS_TOURNAMENT_DESIGN.md (architecture) and docs/review/tournament/NOTES.md (what is built).

import { strokesOn, fmtToPar } from "./golf";
import { courseHandicap } from "./leagueCore";

// ---------------------------------------------------------------- lifecycle
export type TourStatus =
  | "draft" | "published" | "registration" | "in_progress" | "suspended" | "resumed"
  | "cancelled" | "finalized" | "corrected";

export const STATUS_LABEL: Record<TourStatus, string> = {
  draft: "Draft", published: "Published", registration: "Registration open", in_progress: "In progress",
  suspended: "Suspended", resumed: "Resumed", cancelled: "Cancelled", finalized: "Final", corrected: "Final (corrected)",
};

// Organizer actions and the states each may run from. Anything not listed is refused by the server.
export type TourAction = "publish" | "openRegistration" | "closeRegistration" | "start" | "suspend" | "resume" | "finalize" | "correct" | "cancel" | "unpublish";
export const TRANSITIONS: Record<TourAction, { from: TourStatus[]; to: TourStatus | null }> = {
  publish:           { from: ["draft"], to: "published" },
  unpublish:         { from: ["published"], to: "draft" },
  openRegistration:  { from: ["published"], to: "registration" },
  closeRegistration: { from: ["registration"], to: "published" },
  start:             { from: ["published", "registration"], to: "in_progress" },
  suspend:           { from: ["in_progress", "resumed"], to: "suspended" },
  resume:            { from: ["suspended"], to: "resumed" },
  finalize:          { from: ["in_progress", "resumed", "suspended"], to: "finalized" },
  correct:           { from: ["finalized", "corrected"], to: "corrected" },
  cancel:            { from: ["draft", "published", "registration", "in_progress", "suspended", "resumed"], to: "cancelled" },
};
export function canTransition(status: TourStatus, action: TourAction): boolean {
  return !!TRANSITIONS[action] && TRANSITIONS[action].from.includes(status);
}
// Scores are accepted from golfers ONLY while the round is live. Before start, while suspended, and once
// final/cancelled the server refuses every scoring op (finalized results change only through an audited correction).
export const SCORING_OPEN: TourStatus[] = ["in_progress", "resumed"];
export const isScoringOpen = (s: TourStatus) => SCORING_OPEN.includes(s);
export const isLive = (s: TourStatus) => s === "in_progress" || s === "resumed" || s === "suspended";
export const isOfficial = (s: TourStatus) => s === "finalized" || s === "corrected";
export const isPreStart = (s: TourStatus) => s === "draft" || s === "published" || s === "registration";

// ---------------------------------------------------------------- configuration
export type TourFormat = "net" | "gross" | "both";
export type TieBreak = "cardoff" | "shared";
export interface FlightBand { name: string; max: number | null } // upper playing-handicap bound (inclusive); null = no limit

export interface TourCourse {
  id: string | null; name: string; where?: string; teeName: string | null; layout?: string;
  holeNums: number[]; pars: (number | null)[] | null; si: (number | null)[] | null; yards: (number | null)[] | null;
  rating: number | null; slope: number | null;
}
export interface TourConfig {
  name: string;
  startsAt: number | null;          // first tee time (epoch ms)
  tz: string | null;
  course: TourCourse | null;
  format: TourFormat;               // which competitions run (both = parallel gross + net on ONE scorecard)
  allowance: number;                // handicap allowance % (net), 0..100
  maxHcp: number;                   // cap on the playing handicap, 0..54
  regClosesAt: number | null;       // self-registration closes (null = at the start)
  capacity: number | null;          // field size limit (null = none)
  waitlist: boolean;
  guests: boolean;                  // golfers may register without an account (device-held guest pass)
  groupSize: number;                // 2..5
  teeInterval: number;              // minutes between groups
  flights: FlightBand[];            // T1 — empty = one field
  tieBreak: TieBreak;               // T1 — card-off (last 9/6/3/1) or shared ties
}
export const DEFAULT_CONFIG: TourConfig = {
  name: "", startsAt: null, tz: null, course: null, format: "net", allowance: 100, maxHcp: 54,
  regClosesAt: null, capacity: null, waitlist: true, guests: true, groupSize: 4, teeInterval: 10,
  flights: [], tieBreak: "cardoff",
};
const clampN = (v: any, lo: number, hi: number, d: number) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
const ts = (v: any) => (v == null || v === "" ? null : Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v)) : null);

export function cleanTourCourse(c: any): TourCourse | null {
  if (!c || typeof c !== "object") return null;
  const name = String(c.name || "").trim().slice(0, 80); if (!name) return null;
  const holeNums = (Array.isArray(c.holeNums) ? c.holeNums : []).map(Number).filter((n: number) => Number.isInteger(n) && n >= 1 && n <= 36).slice(0, 18);
  if (holeNums.length !== 9 && holeNums.length !== 18) return null;
  const al = (a: any, ok: (n: number) => boolean) => Array.isArray(a) ? holeNums.map((_: number, i: number) => { const n = Number(a[i]); return a[i] != null && ok(n) ? n : null; }) : null;
  return {
    id: c.id ? String(c.id).slice(0, 64) : null, name, where: c.where ? String(c.where).slice(0, 80) : undefined,
    teeName: c.teeName ? String(c.teeName).slice(0, 30) : null, layout: c.layout ? String(c.layout).slice(0, 10) : undefined,
    holeNums, pars: al(c.pars, (n) => Number.isInteger(n) && n >= 3 && n <= 6), si: al(c.si, (n) => Number.isInteger(n) && n >= 1 && n <= 18),
    yards: al(c.yards, (n) => n > 0 && n < 1000),
    rating: c.rating != null && Number.isFinite(Number(c.rating)) && Number(c.rating) > 20 && Number(c.rating) < 90 ? Number(c.rating) : null,
    slope: c.slope != null && Number.isFinite(Number(c.slope)) && Number(c.slope) >= 55 && Number(c.slope) <= 155 ? Number(c.slope) : null,
  };
}
export function cleanFlights(raw: any): FlightBand[] {
  if (!Array.isArray(raw)) return [];
  const out: FlightBand[] = [];
  for (const f of raw.slice(0, 6)) {
    const name = String(f?.name || "").trim().slice(0, 20); if (!name) continue;
    const max = f?.max == null || f.max === "" ? null : clampN(f.max, -10, 54, 54);
    out.push({ name, max });
  }
  // bands must ascend with only the last open-ended
  out.sort((a, b) => (a.max == null ? 1e9 : a.max) - (b.max == null ? 1e9 : b.max));
  if (out.length && out[out.length - 1].max != null) out[out.length - 1].max = null;
  return out;
}
// Normalize an organizer config patch onto a base config. Unknown fields are ignored.
export function cleanConfig(patch: any, base: TourConfig = DEFAULT_CONFIG): TourConfig {
  const p = patch && typeof patch === "object" ? patch : {};
  const c: TourConfig = { ...base };
  if ("name" in p) c.name = String(p.name || "").trim().slice(0, 80);
  if ("startsAt" in p) c.startsAt = ts(p.startsAt);
  if ("tz" in p) c.tz = p.tz ? String(p.tz).slice(0, 64) : null;
  if ("course" in p) c.course = cleanTourCourse(p.course);
  if ("format" in p && ["net", "gross", "both"].includes(p.format)) c.format = p.format;
  if ("allowance" in p) c.allowance = Math.round(clampN(p.allowance, 0, 100, 100));
  if ("maxHcp" in p) c.maxHcp = Math.round(clampN(p.maxHcp, 0, 54, 54));
  if ("regClosesAt" in p) c.regClosesAt = ts(p.regClosesAt);
  if ("capacity" in p) c.capacity = p.capacity == null || p.capacity === "" ? null : Math.round(clampN(p.capacity, 2, 200, 200));
  if ("waitlist" in p) c.waitlist = !!p.waitlist;
  if ("guests" in p) c.guests = !!p.guests;
  if ("groupSize" in p) c.groupSize = Math.round(clampN(p.groupSize, 2, 5, 4));
  if ("teeInterval" in p) c.teeInterval = Math.round(clampN(p.teeInterval, 5, 20, 10));
  if ("flights" in p) c.flights = cleanFlights(p.flights);
  if ("tieBreak" in p && (p.tieBreak === "cardoff" || p.tieBreak === "shared")) c.tieBreak = p.tieBreak;
  return c;
}
// What still blocks publishing. Three decisions make a simple one-day event: name, date, course (+ tee).
export function publishProblems(c: TourConfig): string[] {
  const out: string[] = [];
  if (!c.name) out.push("Name the tournament");
  if (!c.startsAt) out.push("Set the date and first tee time");
  if (!c.course) out.push("Choose the course and tee");
  else if (!c.course.pars || c.course.pars.some((x) => x == null)) out.push("The course needs a par for every hole");
  else if ((c.format !== "gross") && (!c.course.si || c.course.si.some((x) => x == null))) out.push("Net scoring needs a stroke index for every hole");
  return out;
}
export const competitionsOf = (f: TourFormat): ("gross" | "net")[] => (f === "both" ? ["net", "gross"] : [f]);

// ---------------------------------------------------------------- handicaps
// Playing handicap = course handicap (WHS when the tee has rating + slope over 18 holes; the index otherwise)
// x allowance %, capped at maxHcp, never negative (golf.ts strokesOn allocates received strokes only). Over nine
// holes the 18-hole figure is applied against the nine's stroke indexes (about half the strokes) — the same
// allocation every other GS2 format uses.
export function playingHandicap(index: number | null, course: TourCourse | null, allowance: number, maxHcp: number): { courseHcp: number; playingHcp: number } {
  const pars = (course?.pars || []).map((p) => Number(p) || 0);
  const ch = courseHandicap(index, course ? { id: course.id, name: course.name, teeName: course.teeName, holeNums: course.holeNums, pars: course.pars, si: course.si, yards: course.yards, rating: course.rating, slope: course.slope } as any : null, pars);
  const ph = Math.max(0, Math.min(maxHcp, Math.round(ch * (allowance / 100))));
  return { courseHcp: ch, playingHcp: ph };
}
export function flightFor(bands: FlightBand[], hcp: number | null): string | null {
  if (!bands.length) return null;
  const h = hcp == null ? 54 : hcp;
  for (const b of bands) if (b.max == null || h <= b.max) return b.name;
  return bands[bands.length - 1].name;
}

// ---------------------------------------------------------------- leaderboard
export type EntryStatus = "active" | "wd" | "dq" | "nc";
export const ENTRY_STATUS_LABEL: Record<EntryStatus, string> = { active: "", wd: "WD", dq: "DQ", nc: "NC" };
export interface BoardHole { num: number; par: number; si: number }
export interface BoardEntry {
  pid: string; name: string; status: EntryStatus; playingHcp: number; flight: string | null;
  penalty: number;                  // total penalty strokes (auditable adjustments; never typed into the card)
  group?: string | null;
}
export interface BoardRow {
  pid: string; name: string; flight: string | null; status: EntryStatus;
  thru: number; complete: boolean; holes: number;
  gross: number; net: number; penalty: number; playingHcp: number;
  toPar: number;                    // for the competition (gross or net), over holes played, penalties included
  pos: number | null; posLabel: string; tied: boolean; decidedBy: string | null;
  group?: string | null;
}
export interface Board { competition: "gross" | "net"; flight: string | null; rows: BoardRow[] }

function lastN(entry: BoardEntry, holes: BoardHole[], scores: Record<string, number>, comp: "gross" | "net", n: number): number {
  const tail = holes.slice(-n);
  let g = 0; for (const h of tail) g += Number(scores[h.num]) || 0;
  if (comp === "gross") return g;
  // USGA-style card-off: deduct the matching fraction of the playing handicap (1/2, 1/3, 1/6, 1/18 for 18 holes).
  // An 18-hole playing handicap spreads ~1/18 per hole whether the round is 18 or 9 holes.
  return g - entry.playingHcp * (n / 18);
}
const CARD_OFF_18 = [9, 6, 3, 1], CARD_OFF_9 = [6, 3, 1];

// One competition's board for a field. `breakTies` applies the configured tie-break (official results); a live
// board shows shared positions ("T3") so nobody is ranked by a card they have not finished.
export function computeBoard(o: {
  holes: BoardHole[]; entries: BoardEntry[]; scores: Record<string, Record<string, number>>;
  competition: "gross" | "net"; tieBreak?: TieBreak; breakTies?: boolean; flight?: string | null;
}): Board {
  const holes = [...o.holes].filter((h) => h && Number.isFinite(h.num)).map((h, i) => ({ ...h, _i: i }));
  const rows: (BoardRow & { _e: BoardEntry; _sc: Record<string, number> })[] = o.entries.map((e) => {
    const sc = o.scores[e.pid] || {};
    let gross = 0, net = 0, par = 0, thru = 0;
    for (const h of holes) {
      const v = Number(sc[h.num]);
      if (!Number.isFinite(v) || v < 1) continue;
      thru++; gross += v; par += h.par;
      net += v - strokesOn(e.playingHcp, h.si);
    }
    gross += e.penalty; net += e.penalty;
    const toPar = (o.competition === "gross" ? gross : net) - par;
    return {
      pid: e.pid, name: e.name, flight: e.flight, status: e.status, thru, holes: holes.length, complete: thru === holes.length && holes.length > 0,
      gross, net, penalty: e.penalty, playingHcp: e.playingHcp, toPar, pos: null, posLabel: "", tied: false, decidedBy: null, group: e.group ?? null,
      _e: e, _sc: sc,
    };
  });
  const ranked = rows.filter((r) => r.status === "active" && r.thru > 0);
  const notStarted = rows.filter((r) => r.status === "active" && r.thru === 0);
  const out = rows.filter((r) => r.status !== "active");
  const steps = holes.length === 9 ? CARD_OFF_9 : CARD_OFF_18;
  const useCardOff = !!o.breakTies && (o.tieBreak || "cardoff") === "cardoff";
  // Ranking key (transitive): score to par, then — for official results with card-off — the last 9/6/3/1 of a
  // COMPLETE card. An incomplete card cannot be carded-off, so on an equal score it ranks after complete cards.
  const keyOf = (r: typeof rows[number]): number[] => {
    if (!useCardOff) return [r.toPar];
    if (!r.complete) return [r.toPar, ...steps.map(() => Number.POSITIVE_INFINITY)];
    return [r.toPar, ...steps.map((n) => lastN(r._e, holes, r._sc, o.competition, n))];
  };
  const keys = new Map(rows.map((r) => [r.pid, keyOf(r)]));
  const cmp = (a: typeof rows[number], b: typeof rows[number]): { d: number; by: string | null } => {
    const x = keys.get(a.pid)!, y = keys.get(b.pid)!;
    for (let i = 0; i < x.length; i++) {
      if (x[i] === y[i] || Math.abs(x[i] - y[i]) < 1e-9) continue;
      const d = x[i] === Number.POSITIVE_INFINITY ? 1 : y[i] === Number.POSITIVE_INFINITY ? -1 : x[i] - y[i];
      if (i === 0) return { d, by: null };
      const n = steps[i - 1];
      return { d, by: x[i] === Number.POSITIVE_INFINITY || y[i] === Number.POSITIVE_INFINITY ? "complete card" : n === 1 ? "last hole" : `last ${n}` };
    }
    return { d: 0, by: null };
  };
  ranked.sort((a, b) => cmp(a, b).d || a.name.localeCompare(b.name));
  // Standard competition ranking: 1, T2, T2, 4. A tie broken by card-off records how it was decided.
  for (let i = 0; i < ranked.length; i++) {
    const r = ranked[i];
    if (i === 0) { r.pos = 1; continue; }
    const c = cmp(ranked[i - 1], r);
    if (c.d === 0) r.pos = ranked[i - 1].pos;
    else {
      r.pos = i + 1;
      if (c.by) { r.decidedBy = c.by; if (!ranked[i - 1].decidedBy) ranked[i - 1].decidedBy = c.by; }
    }
  }
  for (const r of ranked) {
    const n = ranked.filter((x) => x.pos === r.pos).length;
    r.tied = n > 1; r.posLabel = (r.tied ? "T" : "") + String(r.pos);
  }
  for (const r of notStarted) r.posLabel = "";
  for (const r of out) r.posLabel = ENTRY_STATUS_LABEL[r.status];
  notStarted.sort((a, b) => a.name.localeCompare(b.name));
  out.sort((a, b) => a.name.localeCompare(b.name));
  const clean = (r: typeof rows[number]): BoardRow => { const { _e, _sc, ...rest } = r; void _e; void _sc; return rest; };
  return { competition: o.competition, flight: o.flight ?? null, rows: [...ranked, ...notStarted, ...out].map(clean) };
}

// Every board a tournament publishes: one per competition (gross/net) per flight (T1). Field-wide when no flights.
export function computeBoards(o: {
  holes: BoardHole[]; entries: BoardEntry[]; scores: Record<string, Record<string, number>>;
  format: TourFormat; flights: FlightBand[]; tieBreak: TieBreak; breakTies: boolean;
}): Board[] {
  const out: Board[] = [];
  const flightNames = o.flights.length ? o.flights.map((f) => f.name) : [null];
  for (const comp of competitionsOf(o.format)) {
    for (const fl of flightNames) {
      const entries = fl == null ? o.entries : o.entries.filter((e) => e.flight === fl);
      out.push(computeBoard({ holes: o.holes, entries, scores: o.scores, competition: comp, tieBreak: o.tieBreak, breakTies: o.breakTies, flight: fl }));
    }
  }
  return out;
}

export const fmtRelPar = (r: Pick<BoardRow, "thru" | "toPar">) => (r.thru ? fmtToPar(r.toPar) : "–");
export const fmtThru = (r: Pick<BoardRow, "thru" | "complete" | "status">) => (r.status !== "active" ? "" : r.complete ? "F" : r.thru ? String(r.thru) : "–");

// Play order of the frozen course as BoardHoles (par/si required for a net board; gross tolerates missing si).
export function boardHoles(course: TourCourse | null): BoardHole[] {
  if (!course) return [];
  return course.holeNums.map((num, i) => ({ num, par: Number(course.pars?.[i]) || 4, si: Number(course.si?.[i]) || 18 }));
}

// Tee times for N groups from the first tee and interval (minutes).
export function teeTimeFor(first: number | null, interval: number, groupNo: number): number | null {
  if (!first) return null;
  return first + (Math.max(1, groupNo) - 1) * interval * 60000;
}
