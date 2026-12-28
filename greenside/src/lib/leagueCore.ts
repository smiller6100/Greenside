// P4 leagues — the PURE league computation module (no I/O, no DOM). Shared by the League Durable Object
// (authoritative results/standings served to every screen) and unit tests. Scoring is NOT re-implemented here:
// a member's event result is derived from the authoritative round state through golf.ts `computeStandings`
// (gross / net / stableford over the holes actually played) and `strokesOn` (handicap strokes per hole).
// This module only adds league rules on top: course handicap, flights, substitutes, weekly finish points
// (ties split), season totals and drop-worst-N.
import { computeStandings, strokesOn, sisOf, type RoundState } from "./golf";
import { playSides, DEFAULT_MATCH_POINTS, cleanAllowance, defaultAllowance, sideA, sideB, type MatchPointsRule, type MatchOutcome, type LeagueMatchFormat, type Pairing } from "./leagueMatch";
import { cleanSchedule, cleanPolicy, classifyPlay, type ScheduleConfig, type PlayPolicy, type PlayMode, type Timing, type PlayException } from "./leagueSchedule"; // LGSCHED9

export type ScoringFormat = "net" | "gross" | "stableford" | "match";
export const SCORING_FORMATS: { id: ScoringFormat; label: string; help: string }[] = [
  { id: "net", label: "Net stroke", help: "Lowest net score to par wins the week" },
  { id: "gross", label: "Gross stroke", help: "Lowest gross score to par wins the week" },
  { id: "stableford", label: "Stableford", help: "Most net Stableford points wins the week" },
  { id: "match", label: "Match play", help: "Weekly one-on-one net matches: points for each hole won plus a bonus for winning the match" },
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
  matchPoints?: MatchPointsRule;        // format "match": points per hole won + points for winning the match
  matchFormat?: LeagueMatchFormat;      // format "match": "singles" (absent = singles) or two-man "fourball" (better ball)
  matchAllowance?: number;              // format "match": handicap allowance % (absent = 100 singles / 90 better ball)
  createdAt?: number;
  // LGSCHED9 (additive; absent on older seasons = no generated schedule, no makeup/advance play, ties split):
  schedule?: ScheduleConfig | null;     // how the season's events were generated (kept for regeneration / duplication)
  play?: PlayPolicy;                    // makeup / advance play policy
  tieRule?: TieRule;                    // "split" (default): tied finishers share the places' points; "high": each gets the higher place's points
}
export type TieRule = "split" | "high";
export interface Member {
  id: string; name: string; accountId?: string | null;
  hcp: number | null;                   // handicap index used by the league
  hcpSource?: "gs2" | "league" | null;  // gs2 = the golfer's GS2 index at join; league = entered by the admin
  flight?: string | null;               // manual flight assignment
  joined?: number;
  removedAt?: number | null;            // soft-removed (former member): kept for history, never re-flighted or locked
}
export interface EventCourse {
  id: string | null; name: string; where?: string; teeName?: string | null; layout?: string;
  holeNums: number[]; pars: (number | null)[] | null; si: (number | null)[] | null; yards: (number | null)[] | null;
  rating?: number | null; slope?: number | null;
  teeCategory?: string | null;      // the scoring category of the tee's card (men / women / ...) when its rows differ
  nines?: string[];                 // P16: a course with named nines: the nines played, in order (holeNums are play order there)
}
// A substitute plays for one member this week. `id` is the substitute's OWN golfer identity (separate from the
// member who receives the points); absent on substitutes saved before identities existed.
export interface EventSub { memberId: string; name: string; hcp: number | null; id?: string }
// How a round player was associated with a league member (or substitute). Never a name alone:
//   player-key  the submitting member proved they are that round player with the round's per-player key
//   round-host  the submitting member holds the round's host (scorekeeper) token and declared that player as them
//               (only when the round player carries the member's own roster name)
//   account     the round is a managed outing and the member's VERIFIED GS2 account owns that round player's slot
//   member      legacy: a member confirmation recorded before confirmations required a round credential
//   admin       the league admin assigned or confirmed it
export type AssocMethod = "player-key" | "round-host" | "account" | "member" | "admin";
export interface ResultAssoc { method: AssocMethod; by: string; at: number; playerId: string }
// Handicap provenance shown next to every course handicap:
//   league      index entered by the league admin
//   estimated   GS2 estimated index the golfer brought when joining (self-reported, not verified)
//   provisional no league index: the handicap on the round card was used
export type HcpStatus = "league" | "estimated" | "provisional";
export interface EventResult {
  memberId: string; playedBy: string; isSub: boolean;
  hcpIndex: number | null; courseHcp: number; provisionalHcp: boolean;
  holeNums: number[]; pars: number[]; sis: number[]; yards: (number | null)[];
  scores: (number | null)[]; pops: number[];
  thru: number; holes: number; complete: boolean;
  gross: number; net: number; toParGross: number; toParNet: number; stableford: number;
  roundCode: string; courseName: string; teeName?: string | null; submittedAt: number; submittedBy?: string;
  played?: { courseId: string | null; where: string; layout: string | null; nines: string[] | null }; // P16: the course and nines of the round itself (absent on cards filed before)
  playerId?: string; subId?: string | null; assoc?: ResultAssoc; hcpStatus?: HcpStatus; chMethod?: "whs18" | "whs9" | "index" | "card";
  elig?: ("date" | "tee")[];            // eligibility checks the admin knowingly overrode for this card (audited)
  sync?: "confirmed" | "unverified" | "override"; // LGCID: sync status when filed (unverified = filed although a phone hadn't checked in)
  playedOn?: string;                    // LGSCHED9: the local date the round was actually played (never rewritten)
  assisted?: boolean; timing?: Timing;                      // LGSCHED9: ontime | flex | advance | makeup
}
// A card waiting for confirmation (never counted): a teammate's card filed by another golfer, a substitute card,
// or a card whose association needs the admin. Confirmed by that member (own card) or the admin.
// Reasons: teammate (filed by a playing partner), substitute, name_differs (self card whose round name differs, no
// usable round credential), unverified (self card with the member's name but NO round credential — a name alone
// never makes a card official), suggested (admin-filed name suggestion).
// P13: assisted = club suggestions were available in the round and this league does not allow them: the commissioner decides.
// LGSCHED9: offdate = an advance / makeup / flexible-day card waiting for the commissioner's approval.
export interface PendingResult extends EventResult { reason: "teammate" | "substitute" | "name_differs" | "suggested" | "unverified" | "offdate" | "assisted"; proposedBy: string; proposedAt: number }
export interface AuditEntry { at: number; by: string; op: string; memberId?: string; roundCode?: string; reason?: string; detail?: string; rev: number }
// Scoring rules frozen onto a finalized week so later season edits never silently change it.
export interface FrozenRules { format: ScoringFormat; points: number[]; participation: number; subsCount: boolean; flightMode: FlightMode; bands: FlightBand[]; matchPoints?: MatchPointsRule; matchFormat?: LeagueMatchFormat; matchAllowance?: number;
  // LGSCHED9 (absent = 1x, the format's own game id, ties split)
  multiplier?: number; gameId?: string; gameConfig?: Record<string, unknown> | null; tieRule?: TieRule }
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
  officialAt?: number;                           // first finalized with cards in it; stays when the week is reopened
  // Integrity fields (additive; absent on older events = rev 0, nothing pending, no audit yet):
  rev?: number;                                  // bumped on every change to this week (If-Match style ifRev)
  pending?: Record<string, PendingResult>;       // memberId -> card awaiting confirmation
  audit?: AuditEntry[];                          // newest last, capped
  final?: { at: number; by: string; rules: FrozenRules; reason?: string } | null;
  pairings?: Pairing[];                          // format "match": this week's matches (a2/b2 = better-ball partners)
  // LGSCHED9 — event series (all additive; an event without them is a single-date week, exactly as before):
  seriesKey?: string | null;                     // generated slot identity (w:2026-06-01 ...); absent = added by hand
  windowStart?: string; windowEnd?: string;      // playing window (inclusive local dates); absent = the date alone
  playMode?: PlayMode;                           // window | day | dayFlex
  status?: "cancelled" | null; cancelReason?: string;
  edited?: boolean;                              // the commissioner changed a generated event: regeneration leaves it alone
  // Event-specific rules: a game for THIS event (GAMES9 plug-in point: gameId + gameConfig) and a special-event
  // multiplier. Absent = the season default. Frozen into rulesLock when the first card is recorded.
  gameId?: string | null; gameConfig?: Record<string, unknown> | null;
  special?: { label: string; multiplier: number } | null;
  rulesLock?: { at: number; by: string; rules: FrozenRules } | null;
  exceptions?: Record<string, PlayException>;    // memberId -> commissioner-approved off-date range (audited)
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
  const format: ScoringFormat = (["net", "gross", "stableford", "match"] as const).includes(raw?.format) ? raw.format : "net";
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
  const mpN = (v: any, d: number, max: number) => { const n = Number(v); return Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n * 100) / 100 : d; };
  const matchPoints: MatchPointsRule = { hole: mpN(raw?.matchPoints?.hole, DEFAULT_MATCH_POINTS.hole, 10), match: mpN(raw?.matchPoints?.match, DEFAULT_MATCH_POINTS.match, 20) };
  const matchFormat: LeagueMatchFormat = raw?.matchFormat === "fourball" ? "fourball" : "singles";
  const matchAllowance = cleanAllowance(raw?.matchAllowance, matchFormat);
  // LGSCHED9: schedule config, makeup/advance policy and tie rule (validated; a bad schedule is refused, not dropped).
  let schedule: ScheduleConfig | null = null;
  if (raw?.schedule) { const c = cleanSchedule(raw.schedule, { start, end }); if ("error" in c) return { error: c.error }; schedule = c; }
  const tieRule: TieRule = raw?.tieRule === "high" ? "high" : "split";
  return { id, name, start, end, format, points: pts, participation, dropWorst, flightMode, bands, subsCount: raw?.subsCount !== false, hcpBasis, flightBasis, matchPoints, matchFormat, matchAllowance, createdAt: Number(raw?.createdAt) || Date.now(),
    schedule, play: cleanPolicy(raw?.play), tieRule };
}
export function cleanHcp(v: any): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v); if (!Number.isFinite(n) || n < -10 || n > 54) return null;
  return Math.round(n * 10) / 10;
}
/** The names of the nines played, only when they account for every hole. */
export function cleanNines(v: any, holes: number): string[] | null {
  const n = (Array.isArray(v) ? v : []).map((x: any) => String(x ?? "").trim().slice(0, 30)).filter(Boolean);
  return n.length && n.length * 9 === holes ? n : null;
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
    // Only plausible USGA/WHS values are kept (rating 25-85 covers 9- and 18-hole ratings; slope 55-155).
    rating: c.rating != null && Number.isFinite(Number(c.rating)) && Number(c.rating) >= 25 && Number(c.rating) <= 85 ? Number(c.rating) : null,
    slope: c.slope != null && Number.isFinite(Number(c.slope)) && Number(c.slope) >= 55 && Number(c.slope) <= 155 ? Number(c.slope) : null,
    ...(typeof c.teeCategory === "string" && c.teeCategory.trim() && c.teeName ? { teeCategory: c.teeCategory.trim().slice(0, 12) } : {}),
    ...(cleanNines(c.nines, holeNums.length) ? { nines: cleanNines(c.nines, holeNums.length)! } : {}),
  };
}

// ---- handicaps ----
// Course handicap from a handicap index. With an 18-hole rating + slope for the chosen tee (only offered by the
// shared CoursePicker for a full 18 or a natively-rated nine), apply the WHS formula; otherwise the index is used
// directly (par-normalised, same basis as the GS2 estimated index). Plus handicaps are treated as scratch because
// golf.ts `strokesOn` allocates received strokes only. Over a nine, the 18-hole course handicap is applied against
// that nine's real stroke indexes, which allocates about half the strokes — the same allocation golf.ts uses.
// H (integrity): the verified rating/slope is the one stored on the EVENT's course (picked by the admin from the
// course catalog through CoursePicker) — never a value from the submitted round. A 9-hole rating (< 50) over a
// nine applies the WHS 9-hole formula, doubled to the 18-hole scale golf.ts allocates against (so a nine still
// receives about half the strokes). An 18-hole rating is never applied to a nine.
export function courseHandicapInfo(index: number | null, course: EventCourse | null, pars: number[]): { ch: number; method: "whs18" | "whs9" | "index" } {
  if (index == null || !Number.isFinite(index)) return { ch: 0, method: "index" };
  const rated = !!course && course.rating != null && course.slope != null && course.slope >= 55 && course.slope <= 155;
  const par = pars.reduce((a, b) => a + b, 0);
  if (rated && pars.length === 18 && course!.rating! >= 50) return { ch: Math.max(0, Math.round(index * (course!.slope! / 113) + (course!.rating! - par))), method: "whs18" };
  if (rated && pars.length === 9 && course!.rating! < 50) return { ch: Math.max(0, Math.round(2 * ((index / 2) * (course!.slope! / 113) + (course!.rating! - par)))), method: "whs9" };
  return { ch: Math.max(0, Math.round(index)), method: "index" };
}
export function courseHandicap(index: number | null, course: EventCourse | null, pars: number[]): number {
  return courseHandicapInfo(index, course, pars).ch;
}

// ---- results from an authoritative round ----
// `state` is the GolfRound state served by the round's Durable Object; `playerId` is the round player whose
// card becomes this member's result. Totals come from golf.ts computeStandings with the league's handicap.
const playedOf = (st: any): NonNullable<EventResult["played"]> => {
  const c: any[] = Array.isArray(st.course) ? st.course : [], names = [...new Set(c.map((h) => String(h?.nine || "").trim()).filter(Boolean))];
  return { courseId: st.courseId ? String(st.courseId).slice(0, 64) : null, where: String(st.courseWhere || "").slice(0, 80), layout: st.courseLayout ? String(st.courseLayout).slice(0, 10) : null, nines: cleanNines(names.length ? names : st.nines, c.length) };
};
export function resultFromRound(state: RoundState & { courseName?: string; teeName?: string }, playerId: string, o: {
  memberId: string; playedBy: string; isSub: boolean; hcpIndex: number | null; eventHoles: number; event?: LeagueEvent | null; now?: number; submittedBy?: string;
  hcpSource?: "gs2" | "league" | null; assoc?: ResultAssoc; subId?: string | null;
}): EventResult | null {
  const p = (state.players || []).find((x) => x.id === playerId); if (!p) return null;
  const course = [...(state.course || [])].sort((a, b) => a.num - b.num);
  if (!course.length) return null;
  const pars = course.map((h) => h.par), sis = course.map((h) => h.si);
  // No league index → fall back to the handicap on the round card (flagged provisional).
  const provisionalHcp = o.hcpIndex == null;
  const chi = provisionalHcp ? { ch: Math.max(0, Math.round(Number(p.hcp) || 0)), method: "card" as const } : courseHandicapInfo(o.hcpIndex, o.event?.course || null, pars);
  const ch = chi.ch;
  const hcpStatus: HcpStatus = provisionalHcp ? "provisional" : o.isSub || o.hcpSource !== "league" ? "estimated" : "league";
  const copy: RoundState = { ...state, handicapMode: "perHole", players: [{ ...p, hcp: ch, hcpSet: true }] } as RoundState;
  const row = computeStandings(copy, "net")[0];
  const sc = (state.scores || {})[playerId] || {};
  const scores = course.map((h) => (typeof sc[h.num] === "number" ? sc[h.num] : null));
  const thru = scores.filter((v) => v != null).length;
  return {
    memberId: o.memberId, playedBy: o.playedBy, isSub: o.isSub, hcpIndex: o.hcpIndex, courseHcp: ch, provisionalHcp,
    holeNums: course.map((h) => h.num), pars, sis, yards: course.map((h) => (typeof h.yards === "number" ? h.yards : null)),
    scores, pops: course.map((h) => strokesOn(ch, h.si, sisOf(course))),
    thru, holes: course.length, complete: thru === course.length && course.length === o.eventHoles,
    gross: row.gross, net: row.net, toParGross: row.toParGross, toParNet: row.toParNet, stableford: row.points,
    roundCode: String(state.code || ""), courseName: String(state.courseName || ""), teeName: state.teeName || null,
    submittedAt: o.now ?? Date.now(), submittedBy: o.submittedBy,
    playerId, hcpStatus, chMethod: chi.method, played: playedOf(state),
    ...(o.assoc ? { assoc: o.assoc } : {}), ...(o.subId ? { subId: o.subId } : {}),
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
export function splitPoints(season: Pick<Season, "points" | "participation"> & { tieRule?: TieRule }, pos0: number, count: number): number {
  const at = (i: number) => (i < season.points.length ? season.points[i] : season.participation);
  if (season.tieRule === "high") return at(pos0); // LGSCHED9: every tied finisher gets the higher place's points
  let s = 0; for (let i = pos0; i < pos0 + count; i++) s += at(i);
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
  const nr = resultFromRound(st, "x", { memberId: r.memberId, playedBy: r.playedBy, isSub: r.isSub, hcpIndex, eventHoles: ev.holes, event: ev, now: r.submittedAt, submittedBy: r.submittedBy });
  if (!nr) return null;
  // Keep identity + provenance; the handicap status only changes if the index went away.
  return { ...r, ...nr, played: r.played, playerId: r.playerId, assoc: r.assoc, subId: r.subId ?? null, hcpStatus: hcpIndex == null ? "provisional" : (r.hcpStatus === "provisional" ? "estimated" : r.hcpStatus ?? "league") } as EventResult;
}

// F (integrity): the rules a week is scored by. A finalized week carries the rules it was finalized under, so a
// later season edit (format, points, flights, substitutes) never silently rewrites it; open weeks follow the season.
export function rulesOf(season: Season): FrozenRules {
  return { format: season.format, points: [...season.points], participation: season.participation, subsCount: season.subsCount, flightMode: season.flightMode, bands: season.bands.map((b) => ({ ...b })), matchPoints: season.matchPoints ? { ...season.matchPoints } : undefined,
    matchFormat: season.matchFormat || "singles", matchAllowance: season.matchAllowance ?? defaultAllowance(season.matchFormat), tieRule: season.tieRule === "high" ? "high" : "split" };
}
// LGSCHED9 — the rules an event is scored by, in order of authority:
//   1. a finalized event's frozen rules (ev.final.rules)
//   2. the rules LOCKED when the event's first card (on-time, advance or makeup) was recorded (ev.rulesLock.rules)
//   3. otherwise (no card yet) the season defaults with this event's own game and special-event multiplier
// So editing the season defaults never changes an event that has been played; changing a locked event's rules is an
// explicit, reasoned, audited correction (League op event.rules).
export function eventRulesOf(ev: LeagueEvent, season: Season): FrozenRules {
  if (ev.final?.rules) return ev.final.rules;
  if (ev.rulesLock?.rules) return ev.rulesLock.rules;
  const base = rulesOf(season);
  const f = ev.gameId ? gameFormat(ev.gameId) : null;
  const mult = ev.special?.multiplier && ev.special.multiplier > 0 ? ev.special.multiplier : 1;
  return { ...base, ...(f ? { format: f } : {}), gameId: ev.gameId || season.format, gameConfig: ev.gameConfig ?? null, multiplier: mult };
}
export function seasonForEvent(ev: LeagueEvent, season: Season): Season {
  const r = eventRulesOf(ev, season);
  return { ...season, ...r, flightOf: season.flightOf };
}
export const multOf = (season: object) => { const m = Number((season as { multiplier?: number }).multiplier); return m > 0 ? m : 1; };
// ---- LGSCHED9: the league GAME interface (GAMES9 plugs its catalog in here) ----
// An event's game is `gameId` (+ optional `gameConfig`). Today a league event can be scored by the four engines the
// league already runs; GAMES9's catalog registers more ids by mapping each to a league scoring engine. A game id
// with no engine is refused by the server (never offered as decorative). Contract for a registered game:
//   id         stable catalog id (e.g. "net", "stableford", "scramble2")
//   format     the league ranking engine it is scored with ("net" | "gross" | "stableford" | "match")
//   team       optional: team size; a team row's finish points are credited to EVERY member of the team
//   cleanConfig(raw) optional: validates gameConfig (variants, allowances); returns null for "not playable"
export interface LeagueGame { id: string; label: string; format: ScoringFormat; team?: number; cleanConfig?: (raw: unknown) => Record<string, unknown> | null }
const GAMES: Record<string, LeagueGame> = Object.fromEntries(SCORING_FORMATS.map((f) => [f.id, { id: f.id, label: f.label, format: f.id }]));
export function registerLeagueGame(g: LeagueGame) { if (g && g.id && SCORING_FORMATS.some((f) => f.id === g.format)) GAMES[g.id] = g; }
export const leagueGames = (): LeagueGame[] => Object.values(GAMES);
export function gameFormat(id: string): ScoringFormat | null { return GAMES[id]?.format ?? null; }

// Match play: this week's matches from the pairings and each side's card (a counted substitute plays for the member).
export interface WeekMatch { a: string; b: string; a2?: string; b2?: string; outcome: MatchOutcome }
export function eventMatches(ev: LeagueEvent, season0: Season): WeekMatch[] {
  const season = seasonForEvent(ev, season0);
  const card = (id: string) => { const r = ev.results?.[id]; if (!r || (r.isSub && !season.subsCount)) return null; return { holeNums: r.holeNums, sis: r.sis, scores: r.scores, courseHcp: r.courseHcp }; };
  // Weeks finalized before allowances existed have no frozen allowance: they keep the 100% they were scored with.
  const allowance = ev.final?.rules ? (ev.final.rules.matchAllowance ?? 100) : (season.matchAllowance ?? defaultAllowance(season.matchFormat));
  return (ev.pairings || []).map((p) => ({ ...p, outcome: playSides(sideA(p).map(card), sideB(p).map(card), season.matchPoints || DEFAULT_MATCH_POINTS, { finalized: !!ev.finalizedAt, allowance }) }));
}

export function eventLeaderboard(ev: LeagueEvent, season0: Season, members: Member[], currentFlights: Record<string, string>): FlightBoard[] {
  const season = seasonForEvent(ev, season0);
  const { byId, flights } = eventBasis(ev, season, members, currentFlights);
  if (season.format === "match") return matchBoard(ev, season, byId, flights);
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
      const pts = r2(splitPoints(season, i, j - i) * multOf(season)); // LGSCHED9: special-event multiplier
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

// Match play weekly board: each golfer's match points (official matches only), ranked within their flight.
function matchBoard(ev: LeagueEvent, season: Season, byId: Record<string, { id: string; name: string; hcp: number | null }>, flights: Record<string, string>): FlightBoard[] {
  const rows: (BoardRow & { flight: string })[] = [];
  for (const m of eventMatches(ev, season)) {
    // Better ball: both partners on a side receive the side's points.
    const slots: ["A" | "B", string, string][] = [...sideA(m).map((id) => ["A", id, sideB(m).join("+")] as ["A", string, string]), ...sideB(m).map((id) => ["B", id, sideA(m).join("+")] as ["B", string, string])];
    for (const [side, id, oppIds] of slots) {
      const opp = oppIds; if (!byId[id]) continue;
      const o = m.outcome; const r = ev.results?.[id];
      const counted = o.status === "final" || o.status === "forfeit";
      const pts = r2((side === "A" ? o.pointsA : o.pointsB) * multOf(season)); // LGSCHED9
      if (!counted) continue; // unfinished matches are shown in the week's match list, not ranked
      const res = o.status === "forfeit" ? (o.winner === side ? "W/O" : "–") : o.winner === "H" ? "H" : o.winner === side ? "W" : "L";
      rows.push({ memberId: id, name: byId[id].name, playedBy: r?.playedBy || byId[id].name, isSub: !!r?.isSub, counted, note: `vs ${opp.split("+").map((x) => byId[x]?.name || "Former member").join(" & ")}`,
        pos: "", place: null, value: counted ? pts : null, display: res, gross: r?.gross ?? 0, net: r?.net ?? 0, points: counted ? pts : 0, thru: r?.thru ?? 0, holes: r?.holes ?? ev.holes, flight: flights[id] ?? "" });
    }
  }
  return flightOrder(season).map((flight) => {
    const fr = rows.filter((r) => r.flight === flight);
    const c = fr.filter((r) => r.counted).sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
    for (let i = 0; i < c.length;) { let j = i; while (j < c.length && c[j].points === c[i].points) j++; for (let k = i; k < j; k++) { c[k].place = i + 1; c[k].pos = (j - i > 1 ? "T" : "") + (i + 1); } i = j; }
    return { flight, rows: c.map(({ flight: _f, ...r }) => r) };
  }).filter((f) => f.rows.length);
}

// ---- season standings ----
export interface StandingRow {
  memberId: string; name: string; hcp: number | null; pos: string; place: number;
  total: number; played: number; perEvent: { eventId: string; points: number; played: boolean; dropped: boolean }[];
  droppedPoints: number; former?: boolean;
}
export interface FlightStandings { flight: string; rows: StandingRow[] }

export function seasonStandings(season: Season, events: LeagueEvent[], members: Member[], flights: Record<string, string>): { scoredEvents: string[]; flights: FlightStandings[] } {
  const evs = events.filter((e) => e.seasonId === season.id && e.status !== "cancelled").sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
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
    return { memberId: m.id, name: m.name, hcp: m.hcp, pos: "", place: 0, total, played: per.filter((p) => p.played).length, perEvent: per, droppedPoints, flight: flights[m.id] ?? "", former: !!m.removedAt };
  }).filter((r) => !r.former || r.played > 0); // F: a former member keeps the points they earned; one who never played drops off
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

// ---- LEGACY name matching (suggestions only) ----
// Kept for reference/tests: NOT used for attribution any more. League results are associated through
// `associate` (verified member <-> round player); name equality only proposes a card for confirmation.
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

// =====================================================================================================
// Integrity layer (league identity + result integrity). Pure policy functions used by the League DO.
// =====================================================================================================

// ---- D: one lifecycle policy for every endpoint that touches a week ----
// Open week: everything allowed (subject to role). Finalized week: NOTHING changes it except an explicit
// `event.reopen` (admin, with a reason, audited). Corrections to a finalized week = reopen -> fix -> finalize.
export type EventOp = "submit" | "confirm" | "reject" | "result.remove" | "result.confirm" | "result.reject" | "sub.set" | "sub.clear"
  | "event.save" | "event.delete" | "event.relock" | "event.finalize" | "event.reopen" | "pairings.set";
/** Final now, or final once with cards in it and since reopened: its results are never deleted. Weeks reopened before
 *  `officialAt` existed are known by their own history. A week finalized empty and reopened never had a result. */
export function everFinal(ev: LeagueEvent): boolean {
  if (ev.finalizedAt || ev.officialAt) return true;
  const a = ev.audit || [];
  return a.some((x) => x.op === "event.finalize" || x.op === "event.reopen") && (Object.keys(ev.results || {}).length > 0 || a.some((x) => !!x.roundCode || x.op.startsWith("result.")));
}
export function lifecycleCheck(ev: LeagueEvent, op: EventOp): null | { error: string; message: string } {
  if (ev.finalizedAt) {
    if (op === "event.reopen") return null;
    if (op === "event.finalize") return { error: "finalized", message: "This week is already final." };
    return { error: "finalized", message: "This week is final. Reopen it (with a reason) before changing anything." };
  }
  if (op === "event.reopen") return { error: "not_final", message: "This week isn't finalized." };
  return null;
}
// G: If-Match style revision check. `required` (the current Leagues client declares itself with the
// x-league-client header) makes a missing ifRev a refusal; older clients and the Round screen's date-based submit
// (which never had a week revision to send) keep the optional behaviour.
export function revCheck(ev: LeagueEvent, ifRev: unknown, required = false): null | { error: string; message: string; rev: number } {
  if (ifRev === undefined || ifRev === null || ifRev === "") return required ? { error: "rev_required", message: "Refresh the league and try again.", rev: ev.rev || 0 } : null;
  const cur = ev.rev || 0;
  return Number(ifRev) === cur ? null : { error: "stale", message: "This week changed since you opened it. Refresh and try again.", rev: cur };
}

// ---- E: eligibility of a round for a week ----
// Local calendar date of an instant in an IANA zone (DST-correct through Intl).
export function localDateIn(ts: number, tz: string): string | null {
  try {
    const p: Record<string, string> = {};
    for (const x of new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(ts))) if (x.type !== "literal") p[x.type] = x.value;
    return `${p.year}-${p.month}-${p.day}`;
  } catch { return null; }
}
export function validTz(tz: unknown): string | null {
  const t = String(tz || "").slice(0, 64); if (!t) return null;
  return localDateIn(0, t) ? t : null;
}
export type EligOverride = "date" | "tee";
export interface Eligibility { ok: boolean; error?: string; message?: string; overridden?: EligOverride[];
  // LGSCHED9: how the round's play date relates to the event (absent = unknown play date / legacy single-date check)
  timing?: Timing; needsApproval?: boolean; playedOn?: string; dateReason?: string }
// LGSCHED9: the makeup / advance context of an eligibility check (absent = the event's date / window only).
export interface PlayContext { policy?: PlayPolicy | null; season?: { start: string; end: string } | null; exception?: PlayException | null }
// Checks, in order: environment, individual ball (no shared-ball scramble), hole count, hole identities,
// course + pars, tee, played date in the league's time zone, and that every recorded score is a valid stroke
// count with no unresolved score conflict. The admin may knowingly override ONLY the date and tee checks
// (audited); environment, format, holes and course are never overridable.
export function checkEligibility(st: any, ev: LeagueEvent, league: { env?: string; tz?: string | null }, overrides: EligOverride[] = [], play: PlayContext = {}): Eligibility {
  const bad = (error: string, message: string): Eligibility => ({ ok: false, error, message });
  if ((st?.env === "test" ? "test" : "prod") !== (league.env === "test" ? "test" : "prod")) return bad("env_mismatch", "Test rounds can't be submitted to this league.");
  if (st?.teamMode === "scramble" || (st?.teamScores && Object.keys(st.teamScores).length)) return bad("shared_ball", "This round was played as a scramble (one team ball). League results need each golfer's own ball.");
  const holes = [...(st?.course || [])].sort((a: any, b: any) => a.num - b.num);
  if (holes.length !== ev.holes) return bad("hole_count", `This round has ${holes.length} holes; the league week is ${ev.holes} holes.`);
  const c = ev.course;
  if (c && c.holeNums.length) {
    const want = [...c.holeNums].sort((a, b) => a - b).join(","), got = holes.map((h: any) => h.num).join(",");
    if (want !== got) return bad("wrong_holes", "This round was played on different holes than the league week (e.g. back nine vs front nine).");
    if (c.pars && c.pars.some((p, i) => p != null && holes.find((h: any) => h.num === c.holeNums[i])?.par !== p)) return bad("wrong_course", `This round's pars don't match ${c.name}.`);
    if (c.id && st?.courseId && String(st.courseId) !== String(c.id)) return bad("wrong_course", `This round wasn't played at ${c.name}.`);
  }
  const used: EligOverride[] = [];
  if (c?.teeName && st?.teeName && normName(c.teeName) !== normName(st.teeName)) {
    if (!overrides.includes("tee")) return bad("wrong_tee", `This round was played from the ${st.teeName} tees; the league week is set for ${c.teeName}.`);
    used.push("tee");
  }
  const created = Number(st?.createdAt);
  let timing: Timing | undefined, needsApproval: boolean | undefined, playedOn: string | undefined;
  if (ev.status === "cancelled") return bad("cancelled", "This event was cancelled. Rounds can't count for it.");
  if (Number.isFinite(created) && created > 0) {
    const tz = league.tz ? validTz(league.tz) : null;
    if (tz) {
      // LGSCHED9: the local date the round was played, classified against the event's window and the league's
      // makeup / advance policy (playEligibility in leagueSchedule). Every refusal stays error "date_mismatch"
      // (the admin's audited date override applies to all of them); dateReason says which rule refused it.
      playedOn = localDateIn(created, tz) || undefined;
      const pc = classifyPlayLocal(playedOn || "", ev, play);
      if (pc.ok) { timing = pc.timing; needsApproval = pc.needsApproval; }
      else { if (!overrides.includes("date")) return { ok: false, error: "date_mismatch", message: pc.message, dateReason: pc.error }; used.push("date"); }
    } else {
      // No league time zone (leagues created before it existed): the instant must fall inside the event's dates in
      // SOME zone on earth (UTC-12 .. UTC+14).
      const d0 = Date.parse((ev.windowStart && ev.playMode === "window" ? ev.windowStart : ev.date) + "T00:00:00Z"), d1 = Date.parse((ev.windowEnd && ev.playMode === "window" ? ev.windowEnd : ev.date) + "T00:00:00Z");
      const sameDay = created >= d0 - 14 * 3600000 && created < d1 + 36 * 3600000;
      if (!sameDay) { if (!overrides.includes("date")) return bad("date_mismatch", "This round wasn't played on the event date."); used.push("date"); }
      else timing = "ontime";
    }
  }
  for (const row of Object.values(st?.scores || {}) as any[]) for (const v of Object.values(row || {})) {
    if (!(typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 30)) return bad("bad_scores", "This round has an invalid score. Fix it on the scorecard first.");
  }
  // Unresolved authoritative score conflicts, as reported by the round's own record (GolfRound `sconf`, attached by
  // the Worker from /league-verify — never from the client).
  if (Array.isArray(st?.conflicts) ? st.conflicts.length : st?.conflicts && Object.keys(st.conflicts).length) {
    // WS-LG: name every golfer and hole in conflict (per-golfer reason), not just the first.
    const byWho = new Map<string, number[]>();
    for (const c of Array.isArray(st.conflicts) ? st.conflicts : []) {
      const who = (st.players || []).find((p: any) => p?.id === c?.playerId)?.name; if (!who) continue;
      byWho.set(who, [...(byWho.get(who) || []), Number(c.hole)].filter((n) => Number.isFinite(n)).sort((x, y) => x - y));
    }
    const list = [...byWho].map(([n, h]) => `${n}, hole${h.length === 1 ? "" : "s"} ${h.join(", ")}`).join("; ");
    return bad("score_conflict", `This round has an unresolved score conflict${list ? ` (${list})` : ""}. Resolve it on the scorecard first.`);
  }
  return { ok: true, overridden: used, ...(timing ? { timing } : {}), ...(needsApproval ? { needsApproval } : {}), ...(playedOn ? { playedOn } : {}) };
}
// LGSCHED9: an event without a window and with no makeup/advance policy keeps the exact single-date rule (and message).
function classifyPlayLocal(played: string, ev: LeagueEvent, play: PlayContext) {
  const pol = play.policy || { makeup: false, advance: false, approval: true, maxAdvanceDays: 0, makeupDays: 0, withholdAdvance: true, clubAssist: false };
  const season = play.season || { start: "0000-01-01", end: "9999-12-31" };
  const r = classifyPlay(played, ev, pol, season, play.exception || null);
  if (!r.ok && (!ev.playMode || ev.playMode === "day") && !pol.makeup && !pol.advance && r.error !== "cancelled") return { ...r, message: "This round wasn't played on the event date." };
  return r;
}

// E (every path): can a card already stored on a week stay valid for the week's (new) definition? Used when the
// admin edits an open week that already holds cards: the hole set, pars and tee are re-checked against each stored
// card (the card keeps its own copy of them). The play date and the catalog course id can't be re-verified from a
// stored card, so the League DO refuses to change those while the week holds cards.
export function storedCardEligible(r: EventResult, ev: Pick<LeagueEvent, "holes" | "course">): string | null {
  if ((r.holeNums?.length || r.holes) !== ev.holes) return `${r.playedBy}'s card has ${r.holeNums?.length || r.holes} holes`;
  const c = ev.course;
  if (c && c.holeNums.length) {
    const want = [...c.holeNums].sort((a, b) => a - b).join(","), got = [...(r.holeNums || [])].sort((a, b) => a - b).join(",");
    if (want !== got) return `${r.playedBy}'s card was played on different holes`;
    if (c.pars && c.pars.some((p, i) => p != null && r.pars?.[(r.holeNums || []).indexOf(c.holeNums[i])] !== p)) return `${r.playedBy}'s card has different pars`;
  }
  if (c?.teeName && r.teeName && !r.elig?.includes("tee") && normName(c.teeName) !== normName(r.teeName)) return `${r.playedBy}'s card was played from the ${r.teeName} tees`;
  return null;
}

// G + legacy: is a submission of `roundCode` a score CORRECTION of the member's existing official card (association
// unchanged) rather than a new attribution? Same round and the same round player. Legacy cards (filed before
// identities existed) carry no playerId: a re-submission corrects one only when the new association is itself
// verified, or it is the same golfer (same card name) — never another player's scores swapped into an existing card.
export function isCorrection(prev: EventResult | null | undefined, roundCode: string, a: { playerId: string; playedBy: string; official: boolean }): boolean {
  if (!prev || prev.roundCode !== roundCode) return false;
  if (prev.playerId) return prev.playerId === a.playerId;
  return a.official || normName(prev.playedBy) === normName(a.playedBy);
}

// ---- B + C: associating round players with league members ----
// Name equality is only ever a SUGGESTION. A card becomes official through a verified association:
//   - the submitting member's OWN card (they hold their league credential; a round credential upgrades the method)
//   - the admin's explicit assignment
// Every other card (teammates, substitutes, a self-card whose name differs with no round proof) is filed as
// pending until that member or the admin confirms it. A player already associated with a member for this round
// in this week is never re-associated with someone else by a later submission (verified identity wins).
export interface RoundProof { playerId: string; method: "player-key" | "round-host" | "account" }
// Does a Worker-verified round credential make `player` this member's card? Names can only BLOCK, never grant:
//   player-key  yes, unless the round player carries ANOTHER active member's or this week's substitute's name
//               (a scorekeeper's device holds the keys of every player it created, so a key alone must not let it
//               take a card that is recognisably someone else's)
//   account     yes (the League DO has already checked the proof's account is this member's verified account)
//   round-host  only when the round player carries this member's own roster name
export function proofEstablishes(proof: RoundProof | null | undefined, player: { id: string; name: string }, member: Member, others: { name: string }[]): boolean {
  if (!proof || proof.playerId !== player.id) return false;
  const same = normName(player.name) === normName(member.name);
  if (proof.method === "account") return true;
  if (proof.method === "round-host") return same;
  if (proof.method === "player-key") return same || !others.some((o) => normName(o.name) === normName(player.name));
  return false;
}
export interface AssocInput {
  players: { id: string; name: string }[];
  members: Member[];               // active members only
  subs: EventSub[];
  me: { admin: boolean; memberId: string | null };
  asPlayerId?: string | null;      // the submitter's declared round player ("this is me" on their device)
  proof?: RoundProof | null;       // Worker-verified round credential for asPlayerId
  assign?: Record<string, string> | null; // admin only: playerId -> "m:<memberId>" | "s:<memberId>" (sub for member)
  taken?: Record<string, string>;  // playerId -> memberId already associated for THIS round in this week
}
export interface Assoc { playerId: string; memberId: string; isSub: boolean; playedBy: string; subId: string | null; official: boolean; method: AssocMethod | null; reason?: PendingResult["reason"] }
export function associate(i: AssocInput): { assocs: Assoc[]; conflicts: { name: string; reason: string }[]; unmatched: string[]; selfError?: string } {
  const players = i.players || []; const out: Assoc[] = []; const conflicts: { name: string; reason: string }[] = [];
  const usedM = new Set<string>(), usedP = new Set<string>();
  const taken = i.taken || {};
  const byId = (id: string) => i.members.find((m) => m.id === id);
  const subFor = (mid: string) => i.subs.find((s) => s.memberId === mid);
  const push = (a: Assoc) => {
    const t = taken[a.playerId];
    if (t && t !== a.memberId) { conflicts.push({ name: a.playedBy, reason: "already_associated" }); usedP.add(a.playerId); return; }
    if (usedM.has(a.memberId) || usedP.has(a.playerId)) return;
    usedM.add(a.memberId); usedP.add(a.playerId); out.push(a);
  };
  let selfError: string | undefined;
  if (i.me.admin && i.assign && Object.keys(i.assign).length) {
    for (const [pid, target] of Object.entries(i.assign)) {
      const p = players.find((x) => x.id === pid); if (!p) continue;
      const [kind, mid] = String(target).split(":"); const m = byId(mid); if (!m) continue;
      if (kind === "s") { const s = subFor(mid); if (!s) { conflicts.push({ name: p.name, reason: "no_substitute" }); continue; } push({ playerId: pid, memberId: mid, isSub: true, playedBy: s.name, subId: s.id || null, official: true, method: "admin" }); }
      else push({ playerId: pid, memberId: mid, isSub: false, playedBy: p.name, subId: null, official: true, method: "admin" });
    }
  } else {
    // 1) the submitter's own card
    if (i.me.memberId) {
      const m = byId(i.me.memberId);
      if (m) {
        const declared = i.asPlayerId && players.some((p) => p.id === i.asPlayerId) ? i.asPlayerId : null;
        const byName = players.filter((p) => normName(p.name) === normName(m.name));
        const pid = declared || (byName.length === 1 ? byName[0].id : null);
        const p = pid ? players.find((x) => x.id === pid)! : null;
        if (p) {
          // A per-player key proves "this device is that player"; the host token proves only "I run this round",
          // so it makes the self-card official only when the names also agree.
          // Official ONLY through a verified round credential (proofEstablishes). A matching name with no proof is
          // filed as pending ("unverified") for the admin — a name never establishes attribution.
          const sameName = normName(p.name) === normName(m.name);
          const others = [...i.members.filter((x) => x.id !== m.id), ...i.subs];
          const proven = proofEstablishes(i.proof, p, m, others);
          if (taken[p.id] && taken[p.id] !== m.id) selfError = "player_taken"; // a verified association already holds this player
          else if (subFor(m.id)) selfError = "has_substitute";
          else push({ playerId: p.id, memberId: m.id, isSub: false, playedBy: p.name, subId: null, official: proven, method: proven ? i.proof!.method : null, reason: proven ? undefined : sameName ? "unverified" : "name_differs" });
        } else if (!i.me.admin) selfError = byName.length > 1 ? "ambiguous_self" : "not_in_round";
      }
    }
    // 2) everyone else: suggestions by name, pending confirmation
    for (const p of players) {
      if (usedP.has(p.id)) continue;
      const k = normName(p.name);
      const s = i.subs.find((x) => normName(x.name) === k);
      if (s && byId(s.memberId)) { push({ playerId: p.id, memberId: s.memberId, isSub: true, playedBy: s.name, subId: s.id || null, official: false, method: null, reason: "substitute" }); continue; }
      const m = i.members.find((x) => normName(x.name) === k);
      if (m && !subFor(m.id)) push({ playerId: p.id, memberId: m.id, isSub: false, playedBy: p.name, subId: null, official: false, method: null, reason: i.me.memberId ? "teammate" : "suggested" });
    }
  }
  const unmatched = players.filter((p) => !out.some((a) => a.playerId === p.id)).map((p) => p.name);
  return { assocs: out, conflicts, unmatched, selfError };
}
