// Tournaments (T0 + T1 + T2) — the shared, PURE competition-rules layer. No DOM, no storage, no network: the
// GolfRound Durable Object (worker/tournament.ts) and the tournament screens import the SAME functions, so the
// server's official result and the golfer's live board can never disagree. Golf math is reused, never forked:
// strokes received come from golf.ts `strokesOn` (the everyday engine, which also gives strokes back for plus
// handicaps), course handicap from the WHS formula (index x slope/113 + rating - par, as leagueCore, but keeping
// plus handicaps), so a tournament round reads exactly like the same round played casually or in a league.
//
// See docs/GSS_TOURNAMENT_DESIGN.md (architecture) and docs/review/tournament/NOTES.md (what is built).

import { strokesOn, sisOf, fmtToPar } from "./golf";
import { cleanT3, DEFAULT_START, DEFAULT_ELIGIBILITY, type StartPlan, type Eligibility, type SkinsRule } from "./tourFormats";
import { cleanMatch, type MatchRule } from "./tourMatch"; // WS-T5 — match play knockout format
import { cleanTeam, type TeamRule } from "./tourTeams";   // WS-T5 — team stroke-play formats
import { courseHandicapU, playingFrom, roundWHS, isUnrounded, HCP_CALC, ORGANIZED_STROKE_DEFAULT, type HcpCalc } from "./whs"; // TOUR7 — versioned Playing Handicap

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
  rating: number | null; slope: number | null; customCard?: { reason: string };
  teeCategory?: string | null;      // the scoring category of the tee's card (men / women / ...) when its rows differ
}
// T2 — later rounds of a multi-round event. Round 1 uses `startsAt` + `course`; each later round has its own day
// (first tee) and may be played on a different course/tee (null = the round 1 course). Snapshotted per round.
export interface RoundPlan { startsAt: number | null; course: TourCourse | null }
// T2 — cut after round `after`: the top `value` and ties ("top"), or everyone within `value` strokes of the leader
// ("within"), on the `competition` total. Field-wide (flights are not cut separately).
export interface CutRule { after: number; mode: "top" | "within"; value: number; competition: "gross" | "net"; perFlight?: boolean }
export type CheckinMode = "off" | "warn" | "require";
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
  rounds: number;                   // T2 — 1..4 rounds (T6: up to 5 for a match play knockout) (a single-round event is a parent with one child round)
  laterRounds: RoundPlan[];         // T2 — rounds 2..N (length rounds - 1)
  cut: CutRule | null;              // T2 — optional cut after round N
  checkin: CheckinMode;             // off: not used · warn: shown, never blocks · require: no scores until checked in
  // T3/T4 (src/lib/tourFormats.ts) — older records get the defaults on read
  start: StartPlan;                 // tee times / two tees / shotgun, one or two waves
  eligibility: Eligibility;         // entry rules (handicap index range, index required)
  skins: SkinsRule | null;          // tournament skins side game (no carry-over)
  series: string | null;            // order-of-merit series this event counts toward
  prizePlaces: number;              // positions a playoff may be recorded for (1 = first place only)
  // WS-T5 (T4) — event format beyond individual stroke play (null = individual stroke play). Exclusive.
  match: MatchRule | null;          // match play knockout (src/lib/tourMatch.ts)
  team: TeamRule | null;            // team stroke play: better ball, aggregate, scramble (src/lib/tourTeams.ts)
}
export const DEFAULT_CONFIG: TourConfig = {
  name: "", startsAt: null, tz: null, course: null, format: "net", allowance: ORGANIZED_STROKE_DEFAULT /* WHS8: new events (was 100) */, maxHcp: 54,
  regClosesAt: null, capacity: null, waitlist: true, guests: true, groupSize: 4, teeInterval: 10,
  flights: [], tieBreak: "cardoff", rounds: 1, laterRounds: [], cut: null, checkin: "warn",
  start: DEFAULT_START, eligibility: DEFAULT_ELIGIBILITY, skins: null, series: null, prizePlaces: 3,
  match: null, team: null,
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
    ...(typeof c.teeCategory === "string" && c.teeCategory.trim() && c.teeName ? { teeCategory: c.teeCategory.trim().slice(0, 12) } : {}),
    // P11 — the organizer's explicit "this is our own scorecard" declaration (a course not in the GS2 database).
    ...(c.customCard && typeof c.customCard === "object" && String(c.customCard.reason || "").trim().length >= 3 ? { customCard: { reason: String(c.customCard.reason).trim().slice(0, 200) } } : {}),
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
  if ("checkin" in p && (p.checkin === "off" || p.checkin === "warn" || p.checkin === "require")) c.checkin = p.checkin;
  // Older records (T0/T1) have none of the T2 fields: a single round, no cut.
  if (!Number.isInteger(c.rounds) || c.rounds < 1) c.rounds = 1;
  if (!Array.isArray(c.laterRounds)) c.laterRounds = [];
  if (c.cut === undefined) c.cut = null;
  if (!c.checkin) c.checkin = "warn";
  if ("rounds" in p) c.rounds = Math.round(clampN(p.rounds, 1, ("match" in p ? p.match : c.match) ? 5 : 4, 1)); // T6: a 32-side knockout has 5 bracket rounds
  if ("laterRounds" in p && Array.isArray(p.laterRounds)) c.laterRounds = p.laterRounds.slice(0, 4).map((r: any) => ({ startsAt: ts(r?.startsAt), course: r?.course ? cleanTourCourse(r.course) : null }));
  // keep exactly rounds-1 later rounds (a new round defaults to the next day, same tee time, same course)
  const later: RoundPlan[] = [];
  for (let i = 0; i < c.rounds - 1; i++) {
    const prev = i === 0 ? c.startsAt : (later[i - 1]?.startsAt ?? null);
    later.push(c.laterRounds[i] ? { ...c.laterRounds[i] } : { startsAt: prev ? prev + 86400000 : null, course: null });
  }
  c.laterRounds = later;
  if ("cut" in p) c.cut = cleanCut(p.cut, c.rounds);
  else if (c.cut && (c.cut.after >= c.rounds)) c.cut = null;
  if (c.cut && c.format !== "both" && c.cut.competition !== c.format) c.cut = { ...c.cut, competition: c.format };
  cleanT3(p, c);
  // WS-T5 — format: match play knockout XOR team stroke play (older records: individual stroke play)
  if ("match" in p) c.match = cleanMatch(p.match);
  if ("team" in p) c.team = cleanTeam(p.team);
  if (c.match === undefined) c.match = null;
  if (c.team === undefined) c.team = null;
  if (c.match && c.team) { if ("team" in p && p.team) c.match = null; else c.team = null; }
  if (c.match) { c.cut = null; c.allowance = 100; }
  if (c.team) c.cut = null; // T6 — team events may run over several rounds (teams stay together); no cut on team standings
  if (!c.match && c.rounds > 4) { c.rounds = 4; c.laterRounds = c.laterRounds.slice(0, 3); }
  if (c.cut && c.cut.perFlight && !c.flights.length) c.cut = { ...c.cut, perFlight: false };
  return c;
}
export function cleanCut(raw: any, rounds: number): CutRule | null {
  if (!raw || typeof raw !== "object" || rounds < 2) return null;
  const after = Math.round(clampN(raw.after, 1, rounds - 1, 1));
  const mode = raw.mode === "within" ? "within" : "top";
  const value = Math.round(clampN(raw.value, mode === "top" ? 1 : 0, mode === "top" ? 200 : 30, mode === "top" ? 10 : 10));
  const competition = raw.competition === "gross" ? "gross" : "net";
  return { after, mode, value, competition, perFlight: !!raw.perFlight };
}
export const cutText = (c: CutRule) => `Cut after round ${c.after}: ${c.mode === "top" ? `top ${c.value} and ties` : `within ${c.value} stroke${c.value === 1 ? "" : "s"} of the lead`}${c.perFlight ? " in each flight" : ""} (${c.competition})`;
// What still blocks publishing. Three decisions make a simple one-day event: name, date, course (+ tee).
export function publishProblems(c: TourConfig): string[] {
  const out: string[] = [];
  if (!c.name) out.push("Name the tournament");
  if (!c.startsAt) out.push("Set the date and first tee time");
  if (!c.course) out.push("Choose the course and tee");
  else if (!c.course.pars || c.course.pars.some((x) => x == null)) out.push("The course needs a par for every hole");
  else if ((c.format !== "gross") && (!c.course.si || c.course.si.some((x) => x == null))) out.push("Net scoring needs a stroke index for every hole");
  (c.laterRounds || []).forEach((r, i) => {
    const n = i + 2; const prev = i === 0 ? c.startsAt : c.laterRounds[i - 1].startsAt;
    if (!r.startsAt) out.push(`Set the date and first tee time for round ${n}`);
    else if (prev && r.startsAt <= prev) out.push(`Round ${n} must start after round ${n - 1}`);
    if (r.course) {
      if (!r.course.pars || r.course.pars.some((x) => x == null)) out.push(`Round ${n}: the course needs a par for every hole`);
      else if (c.format !== "gross" && (!r.course.si || r.course.si.some((x) => x == null))) out.push(`Round ${n}: net scoring needs a stroke index for every hole`);
    }
  });
  if (c.cut && c.cut.after >= c.rounds) out.push("The cut must come before the final round");
  return out;
}
export const roundCourse = (c: TourConfig, n: number): TourCourse | null => (n <= 1 ? c.course : (c.laterRounds[n - 2]?.course || c.course));
export const roundStart = (c: TourConfig, n: number): number | null => (n <= 1 ? c.startsAt : (c.laterRounds[n - 2]?.startsAt ?? null));
export const competitionsOf = (f: TourFormat): ("gross" | "net")[] => (f === "both" ? ["net", "gross"] : [f]);

// ---------------------------------------------------------------- handicaps
// Course handicap (WHS): index x slope/113 + (rating - par) when the tee has rating + slope (18 holes, or a
// nine with a nine-hole rating); the index otherwise. PLUS handicaps are kept: an index of +2.4 (stored as -2.4)
// gives a NEGATIVE course handicap, and the golfer gives strokes back (golf.ts strokesOn, from stroke index 18).
// The same formula as leagueCore.courseHandicapInfo, without its floor at 0.
export function courseHandicapWHS(index: number | null, course: TourCourse | null): { ch: number; method: "whs18" | "whs9" | "index" } {
  if (index == null || !Number.isFinite(index)) return { ch: 0, method: "index" };
  const pars = (course?.pars || []).map((p) => Number(p) || 0);
  const par = pars.reduce((a, b) => a + b, 0);
  const rated = !!course && course.rating != null && course.slope != null && course.slope >= 55 && course.slope <= 155;
  if (rated && pars.length === 18 && course!.rating! >= 50) return { ch: Math.round(index * (course!.slope! / 113) + (course!.rating! - par)), method: "whs18" };
  if (rated && pars.length === 9 && course!.rating! < 50) return { ch: Math.round(2 * ((index / 2) * (course!.slope! / 113) + (course!.rating! - par))), method: "whs9" };
  return { ch: Math.round(index), method: "index" };
}
// Playing handicap = course handicap x allowance %, capped at maxHcp. Plus handicaps stay negative (floor -15).
// Over nine holes the 18-hole figure is applied against the nine's stroke indexes (about half the strokes) — the
// same allocation every other GS2 format uses.
// TOUR7 — versioned (src/lib/whs.ts). HCP_CALC: the allowance applies to the UNROUNDED Course Handicap and the
// Playing Handicap is rounded once (Rule 6.2a); `chu` (unrounded, for the holes of the tee: a nine's own value on a
// nine-hole tee) is returned for match play, which differences unrounded values. On a nine-hole tee the stored
// figures stay 18-hole equivalents (2 x the nine's value) so strokesOn gives exactly the nine's strokes.
// HCP_LEGACY (events locked before TOUR7): the old rounded-first arithmetic, unchanged.
export function playingHandicap(index: number | null, course: TourCourse | null, allowance: number, maxHcp: number, calc: HcpCalc = HCP_CALC): { courseHcp: number; playingHcp: number; chu?: number } {
  if (!isUnrounded(calc)) { // WHS8: whs-2024.1 and whs-2024.2 share this sequence
    const ch = courseHandicapWHS(index, course).ch;
    const ph = Math.max(-15, Math.min(maxHcp, Math.round(ch * (allowance / 100))));
    return { courseHcp: ch, playingHcp: ph === 0 ? 0 : ph }; // never -0
  }
  const { chu, method } = courseHandicapU(index, course);
  const k = method === "whs9" ? 2 : 1;
  const ph = Math.max(-15, Math.min(maxHcp, k * playingFrom(chu, allowance)));
  return { courseHcp: k * roundWHS(chu), playingHcp: ph === 0 ? 0 : ph, chu: Math.round(chu * 1e4) / 1e4 };
}
// "+2" for a plus handicap, "12" otherwise.
export const fmtHcp = (n: number | null | undefined) => (n == null ? "—" : n < 0 ? `+${-n}` : String(n));
// Parse a typed index: "+2.4" means plus 2.4 (stored -2.4); "12.4" is 12.4.
export function parseIndex(s: string): number | null {
  const t = String(s || "").trim(); if (!t) return null;
  const plus = t.startsWith("+"); const n = Number(t.replace(/^\+/, ""));
  if (!Number.isFinite(n)) return null;
  return plus ? -Math.abs(n) : n;
}
// Where a golfer's handicap index came from — shown wherever the handicap is, so nobody mistakes a self-reported
// or GS2-estimated number for an authority-verified one.
export type HcpSource = "self" | "gs2" | "committee" | "none";
export const HCP_SOURCE_LABEL: Record<HcpSource, string> = { self: "Self-reported", gs2: "GS2 estimate", committee: "Set by committee", none: "No index (scratch)" };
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
  holes?: BoardHole[];              // T3 — this golfer's counted holes when they differ (shortened split/shotgun round)
  start?: number | null;            // T3 — the hole number this golfer's group started on
}
export interface BoardRow {
  pid: string; name: string; flight: string | null; status: EntryStatus;
  thru: number; complete: boolean; holes: number;
  gross: number; net: number; penalty: number; playingHcp: number;
  toPar: number;                    // for the competition (gross or net), over holes played, penalties included
  pos: number | null; posLabel: string; tied: boolean; decidedBy: string | null;
  group?: string | null;
  start?: number | null;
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
  const holesOf = (e: BoardEntry) => (e.holes && e.holes.length ? e.holes : holes);
  const rows: (BoardRow & { _e: BoardEntry; _sc: Record<string, number> })[] = o.entries.map((e) => {
    const sc = o.scores[e.pid] || {};
    let gross = 0, net = 0, par = 0, thru = 0;
    const eh = holesOf(e);
    for (const h of eh) {
      const v = Number(sc[h.num]);
      if (!Number.isFinite(v) || v < 1) continue;
      thru++; gross += v; par += h.par;
      net += v - strokesOn(e.playingHcp, h.si, sisOf(eh));
    }
    gross += e.penalty; net += e.penalty;
    const toPar = (o.competition === "gross" ? gross : net) - par;
    return {
      pid: e.pid, name: e.name, flight: e.flight, status: e.status, thru, holes: eh.length, complete: thru === eh.length && eh.length > 0,
      gross, net, penalty: e.penalty, playingHcp: e.playingHcp, toPar, pos: null, posLabel: "", tied: false, decidedBy: null, group: e.group ?? null, start: e.start ?? null,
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
    return [r.toPar, ...steps.map((n) => lastN(r._e, holesOf(r._e), r._sc, o.competition, n))];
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


// ---------------------------------------------------------------- T2: multi-round aggregate, cut, playoff
// A tournament is a PARENT event with one or more CHILD rounds. A single-round event is a parent with one child,
// which is why the T0/T1 single-round board above is unchanged. A multi-round event's standings are the SUM of
// each counted round (a cancelled round does not count; a shortened round counts the holes the committee
// declared), computed from each round's authoritative card with THAT round's playing handicap (per-round
// course/tee snapshot).
export type RoundStatus = "scheduled" | "live" | "suspended" | "complete" | "cancelled";
export const ROUND_STATUS_LABEL: Record<RoundStatus, string> = { scheduled: "Scheduled", live: "Live", suspended: "Suspended", complete: "Complete", cancelled: "Cancelled" };
export interface AggRoundInput {
  n: number; status: RoundStatus;
  holes: BoardHole[];                                    // counted holes, play order
  scores: Record<string, Record<string, number>>;
  hcp: Record<string, number>;                           // playing handicap for this round
  penalty: Record<string, number>;                       // penalty strokes in this round
  holesBy?: Record<string, BoardHole[]>;                 // T3 — per-golfer counted holes (shortened split/shotgun)
}
export interface AggEntry { pid: string; name: string; status: EntryStatus; flight: string | null; missedCut: boolean; group?: string | null; playingHcp: number }
export interface AggRoundCell { n: number; toPar: number | null; strokes: number | null; thru: number; complete: boolean; counted: boolean }
export interface AggRow {
  pid: string; name: string; flight: string | null; status: EntryStatus; missedCut: boolean;
  rounds: AggRoundCell[];
  toPar: number; strokes: number; thru: number; complete: boolean; started: boolean;
  playingHcp: number; penalty: number;
  pos: number | null; posLabel: string; tied: boolean; decidedBy: string | null; move: number | null;
  group?: string | null;
}
export interface AggBoard { competition: "gross" | "net"; flight: string | null; rows: AggRow[]; cutLine: { after: number; toPar: number; projected: boolean; made: number } | null }
export interface Playoff { id: string; competition: "gross" | "net"; flight: string | null; pos?: number; order: string[]; method: "sudden-death" | "aggregate" | "card-off" | "committee"; detail: string; at: number; by: string }
export const PLAYOFF_METHOD_LABEL: Record<Playoff["method"], string> = { "sudden-death": "Sudden-death playoff", aggregate: "Aggregate-holes playoff", "card-off": "Card-off by the committee", committee: "Committee decision" };

const countedRound = (r: AggRoundInput) => r.status !== "cancelled" && r.status !== "scheduled";

// Aggregate board for one competition and field. Ranking: golfers who made the cut (or no cut yet) by total to
// par; then those who missed the cut ("MC", ranked by their total at the cut); then WD/DQ/NC. Official boards
// with card-off break ties on the LAST counted round's last 9/6/3/1 (complete cards only).
export function computeAggregateBoard(o: {
  rounds: AggRoundInput[]; entries: AggEntry[]; competition: "gross" | "net"; tieBreak?: TieBreak; breakTies?: boolean; flight?: string | null;
}): AggBoard {
  const counted = o.rounds.filter(countedRound);
  const last = counted[counted.length - 1] || null;
  const perRound = counted.map((r) => ({ r, board: computeBoard({ holes: r.holes, scores: r.scores, competition: o.competition, entries: o.entries.map((e) => ({ pid: e.pid, name: e.name, status: "active" as EntryStatus, playingHcp: r.hcp[e.pid] ?? e.playingHcp, flight: e.flight, penalty: r.penalty[e.pid] || 0, holes: r.holesBy?.[e.pid] })) }) }));
  const rows: (AggRow & { _k: number[] })[] = o.entries.map((e) => {
    const cells: AggRoundCell[] = o.rounds.map((r) => {
      const pr = perRound.find((x) => x.r.n === r.n);
      const row = pr?.board.rows.find((x) => x.pid === e.pid);
      if (!pr || !row || !row.thru) return { n: r.n, toPar: null, strokes: null, thru: row?.thru || 0, complete: false, counted: !!pr };
      return { n: r.n, toPar: row.toPar, strokes: o.competition === "gross" ? row.gross : row.net, thru: row.thru, complete: row.complete, counted: true };
    });
    const played = cells.filter((c) => c.counted && c.toPar != null);
    const toPar = played.reduce((a, c) => a + (c.toPar || 0), 0);
    const strokes = played.reduce((a, c) => a + (c.strokes || 0), 0);
    const lastCell = last ? cells.find((c) => c.n === last.n) : null;
    const complete = counted.length > 0 && counted.every((r) => cells.find((c) => c.n === r.n)?.complete);
    const penalty = o.rounds.reduce((a, r) => a + (r.penalty[e.pid] || 0), 0);
    return { pid: e.pid, name: e.name, flight: e.flight, status: e.status, missedCut: e.missedCut, rounds: cells, toPar, strokes, thru: lastCell?.thru || 0, complete, started: played.length > 0,
      playingHcp: last ? (last.hcp[e.pid] ?? e.playingHcp) : e.playingHcp, penalty, pos: null, posLabel: "", tied: false, decidedBy: null, move: null, group: e.group ?? null, _k: [] };
  });
  const steps = last && last.holes.length === 9 ? CARD_OFF_9 : CARD_OFF_18;
  const useCardOff = !!o.breakTies && (o.tieBreak || "cardoff") === "cardoff" && !!last;
  const lastHoles = last ? last.holes : [];
  for (const r of rows) {
    if (!useCardOff) { r._k = [r.toPar]; continue; }
    const lc = r.rounds.find((c) => c.n === last!.n);
    if (!r.complete || !lc?.complete) { r._k = [r.toPar, ...steps.map(() => Number.POSITIVE_INFINITY)]; continue; }
    const be: BoardEntry = { pid: r.pid, name: r.name, status: "active", playingHcp: last!.hcp[r.pid] ?? r.playingHcp, flight: r.flight, penalty: 0 };
    r._k = [r.toPar, ...steps.map((n) => lastN(be, last!.holesBy?.[r.pid] || lastHoles, last!.scores[r.pid] || {}, o.competition, n))];
  }
  const cmp = (a: typeof rows[number], b: typeof rows[number]): { d: number; by: string | null } => {
    for (let i = 0; i < a._k.length; i++) {
      const x = a._k[i], y = b._k[i];
      if (x === y || Math.abs(x - y) < 1e-9) continue;
      const d = x === Number.POSITIVE_INFINITY ? 1 : y === Number.POSITIVE_INFINITY ? -1 : x - y;
      if (i === 0) return { d, by: null };
      const n = steps[i - 1];
      return { d, by: x === Number.POSITIVE_INFINITY || y === Number.POSITIVE_INFINITY ? "complete card" : n === 1 ? "last hole" : `last ${n}` };
    }
    return { d: 0, by: null };
  };
  const rank = (list: typeof rows) => {
    list.sort((a, b) => cmp(a, b).d || a.name.localeCompare(b.name));
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      if (i === 0) { r.pos = 1; continue; }
      const c = cmp(list[i - 1], r);
      if (c.d === 0) r.pos = list[i - 1].pos;
      else { r.pos = i + 1; if (c.by) { r.decidedBy = c.by; if (!list[i - 1].decidedBy) list[i - 1].decidedBy = c.by; } }
    }
    for (const r of list) { const n = list.filter((x) => x.pos === r.pos).length; r.tied = n > 1; r.posLabel = (r.tied ? "T" : "") + String(r.pos); }
  };
  const live = rows.filter((r) => r.status === "active" && !r.missedCut && r.started);
  const waiting = rows.filter((r) => r.status === "active" && !r.missedCut && !r.started);
  const mc = rows.filter((r) => r.status === "active" && r.missedCut);
  const out = rows.filter((r) => r.status !== "active");
  rank(live);
  mc.sort((a, b) => a.toPar - b.toPar || a.name.localeCompare(b.name));
  for (const r of mc) { r.pos = null; r.posLabel = "MC"; }
  for (const r of waiting) r.posLabel = "";
  for (const r of out) r.posLabel = ENTRY_STATUS_LABEL[r.status];
  waiting.sort((a, b) => a.name.localeCompare(b.name)); out.sort((a, b) => a.name.localeCompare(b.name));
  const clean = (r: typeof rows[number]): AggRow => { const { _k, ...rest } = r; void _k; return rest; };
  return { competition: o.competition, flight: o.flight ?? null, rows: [...live, ...waiting, ...mc, ...out].map(clean), cutLine: null };
}

export function computeAggregateBoards(o: { rounds: AggRoundInput[]; entries: AggEntry[]; format: TourFormat; flights: FlightBand[]; tieBreak: TieBreak; breakTies: boolean }): AggBoard[] {
  const out: AggBoard[] = [];
  const flightNames = o.flights.length ? o.flights.map((f) => f.name) : [null];
  for (const comp of competitionsOf(o.format)) for (const fl of flightNames) {
    const entries = fl == null ? o.entries : o.entries.filter((e) => e.flight === fl);
    out.push(computeAggregateBoard({ rounds: o.rounds, entries, competition: comp, tieBreak: o.tieBreak, breakTies: o.breakTies, flight: fl }));
  }
  return out;
}

// Who makes the cut, from a FIELD-WIDE aggregate board through the cut round (no card-off: ties at the line all
// make it). Golfers without a score in a counted round cannot make the cut. Returns the line (to par) too.
export function applyCut(board: AggBoard, rule: CutRule): { made: Set<string>; line: number | null } {
  const ranked = board.rows.filter((r) => r.status === "active" && !r.missedCut && r.started && r.pos != null);
  if (!ranked.length) return { made: new Set(), line: null };
  let made: AggRow[];
  if (rule.mode === "top") made = ranked.filter((r) => (r.pos as number) <= rule.value);
  else { const lead = ranked[0].toPar; made = ranked.filter((r) => r.toPar <= lead + rule.value); }
  const line = made.length ? Math.max(...made.map((r) => r.toPar)) : null;
  return { made: new Set(made.map((r) => r.pid)), line };
}

// Golfers eligible for a playoff on a board: active, complete, tied on score (ignoring card-off) for position
// `pos` (1 = first place; T3 also allows prize positions such as a tie for second).
export function playoffCandidates(rows: { pid: string; status: EntryStatus; toPar: number; complete: boolean; missedCut?: boolean; thru: number }[], pos = 1): string[] {
  const live = rows.filter((r) => r.status === "active" && !r.missedCut && r.thru > 0).sort((a, b) => a.toPar - b.toPar);
  if (!live.length) return [];
  const at = live[pos - 1]; if (!at) return [];
  const tied = live.filter((r) => r.toPar === at.toPar);
  // the tie must START at this position (a tie for 2nd is not also a tie "for 3rd")
  if (live.findIndex((r) => r.toPar === at.toPar) !== pos - 1) return [];
  return tied.length > 1 && tied.every((r) => r.complete) ? tied.map((r) => r.pid) : [];
}
// Every position up to `places` that has a playoff-eligible tie on a board.
export function playoffTies(rows: Parameters<typeof playoffCandidates>[0], places: number): { pos: number; pids: string[] }[] {
  const out: { pos: number; pids: string[] }[] = [];
  for (let p = 1; p <= places; p++) { const c = playoffCandidates(rows, p); if (c.length > 1) out.push({ pos: p, pids: c }); }
  return out;
}
// Apply a recorded playoff to a board's rows: the winner takes the playoff position (`pos`, default 1), the other
// playoff golfers share the next position. Other positions are unchanged; the playoff golfers are placed at
// their position in the row order.
export function applyPlayoffs<R extends { pid: string; pos: number | null; posLabel: string; tied: boolean; decidedBy: string | null }>(rows: R[], playoff: Playoff | null | undefined, sharedRunnersUp = true): R[] {
  if (!playoff || playoff.order.length < 2) return rows;
  const inPo = rows.filter((r) => playoff.order.includes(r.pid));
  if (inPo.length !== playoff.order.length) return rows;
  const base = playoff.pos || 1;
  const by = PLAYOFF_METHOD_LABEL[playoff.method].toLowerCase();
  playoff.order.forEach((pid, i) => {
    const r = rows.find((x) => x.pid === pid)!;
    r.pos = i === 0 ? base : sharedRunnersUp ? base + 1 : base + i;
    r.decidedBy = by;
  });
  const runners = playoff.order.slice(1);
  for (const pid of playoff.order) {
    const r = rows.find((x) => x.pid === pid)!;
    r.tied = r.pos !== base && sharedRunnersUp && runners.length > 1;
    r.posLabel = (r.tied ? "T" : "") + String(r.pos);
  }
  // re-place the playoff golfers at their position: winner first, then the runners-up
  const rest = rows.filter((r) => !playoff.order.includes(r.pid));
  const at = rest.findIndex((r) => r.pos == null || (r.pos as number) > base);
  const idx = at < 0 ? rest.length : at;
  return [...rest.slice(0, idx), ...playoff.order.map((pid) => rows.find((x) => x.pid === pid)!), ...rest.slice(idx)];
}
