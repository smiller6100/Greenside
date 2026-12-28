// LGDASH9 — the league dashboard and the direct "Start My Round" journey: pure rules shared by the League DO
// (worker/leagueStart.ts, which decides) and the Leagues screen (which explains). No storage, no fetch.
//
//   playWindow     can this week be played right now (in the league's own time zone)?
//   startBlock     why a golfer can't start this week's round, with the recovery action to offer
//   roundPlan      the ordinary everyday round a league start creates: the week's course, tees and hole layout,
//                  its scoring format, and the golfer (plus playing partners) under their roster names
//   cardStatus     where the golfer's card for a week stands: not started / playing / ready to submit /
//                  submitted / awaiting confirmation / not accepted
//   dashModel      the Overview: current or next event, my position and points, recent results, nearby standings
//
// LGSCHED9 owns playing windows, makeup / advance play and per-event rules. This module only READS them, through
// the same functions the league files a card with: classifyPlay (leagueSchedule) for "may a round played today
// count for this event", and eventRulesOf (leagueCore) for the event's locked / own / season rules. So a round is
// offered exactly when a card from it could be filed, scored by the rules it will be ranked under.
import { cleanNines, courseHandicap, localDateIn, validTz, eventRulesOf, SCORING_FORMATS, type LeagueEvent, type Season, type Member, type ScoringFormat, type EventResult, type PendingResult } from "./leagueCore";
import { classifyPlay, onTimeWindow, evWindow, advanceFrom, makeupDeadline, type PlayPolicy, type PlayException, type Timing } from "./leagueSchedule";

export type WindowState = "open" | "before" | "after" | "final" | "cancelled";
export interface PlayWindow {
  state: WindowState; date: string; today: string;
  from: string; to: string;                 // the on-time window (a single date for a one-day event)
  timing?: Timing; needsApproval?: boolean; // open: how a round played today counts (on time / ahead / makeup / other day)
  opens?: string;                           // before: the first date a round could count
  reason?: string;                          // after: classifyPlay's refusal (makeup_off / makeup_late / date_mismatch)
  deadline?: string | null;                 // after (makeup_late): the makeup deadline that passed
}

/** The event's scoring format: its finalized / locked rules, else its own game, else the season default (LGSCHED9). */
export function eventFormatOf(ev: LeagueEvent, season: Season | Pick<Season, "format">): ScoringFormat {
  let f: string | undefined;
  try { f = (season as Season).points ? eventRulesOf(ev, season as Season).format : undefined; } catch { f = undefined; }
  f = f || ev.final?.rules?.format || ev.rulesLock?.rules?.format || season.format;
  return (SCORING_FORMATS.some((x) => x.id === f) ? f : season.format) as ScoringFormat;
}
export const formatLabel = (f: string) => SCORING_FORMATS.find((x) => x.id === f)?.label || f;

/** "Today" for the league: its own zone when it has one; otherwise the device/server's UTC date. */
export function leagueToday(tz: string | null | undefined, now: number): string {
  const z = tz ? validTz(tz) : null;
  return (z && localDateIn(now, z)) || new Date(now).toISOString().slice(0, 10);
}

// The policy the league files with when a season has none (leagueCore.classifyPlayLocal): no makeup, no advance.
const NO_OFFDATE: PlayPolicy = { makeup: false, advance: false, approval: true, maxAdvanceDays: 0, makeupDays: 0, withholdAdvance: true, clubAssist: false };
export interface PlayCtx { season?: Pick<Season, "start" | "end" | "play"> | null; exception?: PlayException | null }

/** Can a round started now count for this event? Mirrors leagueCore.checkEligibility's date rule exactly: in the
 *  league's zone, today is classified against the event's window and the season's makeup / advance policy (plus a
 *  commissioner's per-golfer exception); a league without a zone accepts only the event's on-time dates as they hold
 *  somewhere on earth. A round started on a day that could never count is never offered. */
export function playWindow(ev: LeagueEvent, tz: string | null | undefined, now: number, play: PlayCtx = {}): PlayWindow {
  const z = tz ? validTz(tz) : null;
  const today = leagueToday(tz, now);
  const on = onTimeWindow(ev), base = { date: ev.date, today, from: on.from, to: on.to };
  if (ev.finalizedAt) return { ...base, state: "final" };
  if (ev.status === "cancelled") return { ...base, state: "cancelled" };
  if (!z) {
    const w = evWindow(ev); const a = ev.playMode === "window" ? w.windowStart : ev.date, b = ev.playMode === "window" ? w.windowEnd : ev.date;
    const d0 = Date.parse(a + "T00:00:00Z"), d1 = Date.parse(b + "T00:00:00Z");
    if (now >= d0 - 14 * 3600000 && now < d1 + 36 * 3600000) return { ...base, state: "open", timing: "ontime", needsApproval: false };
    return now < d0 ? { ...base, state: "before", opens: a } : { ...base, state: "after", reason: "date_mismatch" };
  }
  const pol = (play.season?.play as PlayPolicy | undefined) || NO_OFFDATE;
  const range = play.season ? { start: play.season.start, end: play.season.end } : { start: "0000-01-01", end: "9999-12-31" };
  const pc = classifyPlay(today, ev, pol, range, play.exception || null);
  if (pc.ok) return { ...base, state: "open", timing: pc.timing, needsApproval: !!pc.needsApproval };
  if (pc.error === "advance_off" || pc.error === "advance_too_early") {
    const w = evWindow(ev); const ahead = advanceFrom(ev, pol, range.start);
    const ex = play.exception && play.exception.from > today ? play.exception.from : null;
    const first = [ahead && ahead < w.windowStart ? ahead : null, ev.playMode === "dayFlex" ? w.windowStart : on.from, ex].filter(Boolean).sort()[0] as string;
    return { ...base, state: "before", opens: first };
  }
  return { ...base, state: "after", reason: pc.error, deadline: pc.error === "makeup_late" ? makeupDeadline(ev, pol, range.end) : null };
}

export type BlockCode = "cancelled" | "not_member" | "no_course" | "course_incomplete" | "holes_mismatch" | "before" | "after" | "final"
  | "has_substitute" | "already_filed" | "account_mismatch" | "removed" | "no_season" | "too_many";
/** Who should act to fix it: the golfer, the commissioner, or nobody (it's simply over). */
export type Recover = "join" | "commissioner" | "wait" | "sign_in" | "file_elsewhere" | "none";
export interface Block { code: BlockCode; message: string; recover: Recover }

const dayText = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });

/** The holes the round will be played on, or why the week can't produce one. Pars are never invented: a hole
 *  without a scorecard par blocks the start (the commissioner re-picks the course). */
export function courseRows(ev: LeagueEvent, fill?: { num: number; par?: number | null; si?: number | null; yards?: number | null }[] | null): { rows: { num: number; par: number; si: number; yards: number }[] } | { error: BlockCode } {
  const c = ev.course;
  if (!c || !c.holeNums?.length) return { error: "no_course" };
  if (c.holeNums.length !== ev.holes) return { error: "holes_mismatch" };
  const byNum = new Map((fill || []).map((h) => [Number(h.num), h]));
  const rows: { num: number; par: number; si: number; yards: number }[] = [];
  const usedSi = new Set<number>();
  for (let i = 0; i < c.holeNums.length; i++) {
    const num = c.holeNums[i], f = byNum.get(num);
    const par = c.pars?.[i] ?? (f?.par != null ? Number(f.par) : null);
    if (par == null || !Number.isInteger(par) || par < 2 || par > 7) return { error: "course_incomplete" };
    let si = c.si?.[i] ?? (f?.si != null ? Number(f.si) : null);
    if (si == null || !Number.isInteger(si) || si < 1 || si > 18 || usedSi.has(si)) si = 0; // filled below
    else usedSi.add(si);
    const y = c.yards?.[i] ?? (f?.yards != null ? Number(f.yards) : null);
    rows.push({ num, par, si, yards: y != null && y > 0 && y < 1000 ? Math.round(y) : 0 });
  }
  // A missing stroke index falls back to the next free index in play order (the same "unknown SI" behaviour as a
  // tournament snapshot); the league's own net results use the round's holes, so the round and the league agree.
  let next = 1; for (const r of rows) if (!r.si) { while (usedSi.has(next)) next++; r.si = next; usedSi.add(next); }
  return { rows };
}

export interface StartCtx {
  ev: LeagueEvent; season: Season | null; tz: string | null | undefined; now: number;
  exception?: PlayException | null;         // LGSCHED9: a commissioner-approved off-date range for this golfer
  member: (Member & { accountId?: string | null }) | null; acct?: string | null;
  started?: boolean; startCount?: number;
}
/** Why this golfer can't start the week's round now (null = they can). Order: identity first, then the week. */
export function startBlock(x: StartCtx): Block | null {
  const { ev, member } = x;
  if (!member) return { code: "not_member", message: "You run this league but aren't playing in it. Join the roster to play its rounds.", recover: "join" };
  if (member.removedAt) return { code: "removed", message: "You're no longer on this league's roster.", recover: "commissioner" };
  if (member.accountId && x.acct && member.accountId !== x.acct) return { code: "account_mismatch", message: "This league spot belongs to a different GS2 account than the one signed in on this phone.", recover: "sign_in" };
  if (!x.season) return { code: "no_season", message: "This week isn't part of a season any more.", recover: "commissioner" };
  if (ev.finalizedAt) return { code: "final", message: "This week is final.", recover: "none" };
  if (ev.status === "cancelled") return { code: "cancelled", message: `This event was cancelled${ev.cancelReason ? `: ${ev.cancelReason}` : ""}. It doesn't count in the standings.`, recover: "none" };
  if (ev.results?.[member.id] && !x.started) return { code: "already_filed", message: "Your card for this week is already in.", recover: "none" };
  if ((ev.subs || []).some((s) => s.memberId === member.id)) return { code: "has_substitute", message: "A substitute is playing for you this week.", recover: "commissioner" };
  if (x.started) return null; // resuming is always allowed while the week is open
  const exception = x.exception !== undefined ? x.exception : (ev.exceptions?.[member.id] || null);
  const w = playWindow(ev, x.tz, x.now, { season: x.season, exception });
  if (w.state === "before") return { code: "before", message: `Play opens ${dayText(w.opens || ev.date)}.`, recover: "wait" };
  if (w.state === "after") {
    const when = w.from === w.to ? `play date (${dayText(w.from)})` : `playing window (${dayText(w.from)} to ${dayText(w.to)})`;
    const msg = w.reason === "makeup_late" && w.deadline ? `The makeup deadline for this event (${dayText(w.deadline)}) has passed.`
      : w.reason === "makeup_off" ? `This event's ${when} has passed, and this league doesn't allow makeup rounds.`
      : `This event's ${when} has passed.`;
    return { code: "after", message: msg, recover: "commissioner" };
  }
  const cr = courseRows(ev);
  if ("error" in cr) {
    if (cr.error === "no_course") return { code: "no_course", message: "The commissioner hasn't set the course for this week yet.", recover: "commissioner" };
    if (cr.error === "holes_mismatch") return { code: "holes_mismatch", message: `This week is set for ${ev.holes} holes, but its course layout has ${ev.course?.holeNums.length}.`, recover: "commissioner" };
    // course_incomplete is re-checked by the Worker with the catalog scorecard before it is final (see leagueStart)
  }
  if ((x.startCount || 0) >= 6) return { code: "too_many", message: "This week's round has been started and released too many times. Ask the commissioner.", recover: "commissioner" };
  return null;
}

export interface PlanGolfer { memberId?: string | null; subFor?: string | null; name: string; hcpIndex: number | null; guest?: boolean }
export interface RoundPlan {
  name: string; courseName: string; courseWhere: string; courseId: string | null; courseLayout: string | null; teeName: string;
  course: { num: number; par: number; si: number; yards: number; nine?: string }[]; tees: { name: string; total: number; holes: { num: number; par: number; si: number; yards: number; nine?: string }[] }[];
  rating: number | null; slope: number | null; holesPlayed: number; teeCategory?: string | null; nines?: string[];
  formats: Record<string, boolean>; handicapMode: "perHole"; roundType: "league"; outing: false;
  players: { id: string; name: string; hcp: number; hcpSet?: false }[];
  seats: { playerId: string; memberId: string | null; subFor: string | null; name: string }[];
}
const FORMATS: Record<ScoringFormat, Record<string, boolean>> = {
  net: { net: true, gross: true }, gross: { gross: true, net: true }, stableford: { stableford: true, gross: true }, match: { net: true, gross: true },
};
/** The ordinary everyday round for this week: nothing league-specific in how it plays (Round.tsx unchanged). */
export function roundPlan(ev: LeagueEvent, season: Season, leagueName: string, golfers: PlanGolfer[], rows: { num: number; par: number; si: number; yards: number }[]): RoundPlan {
  const c = ev.course!;
  const pars = rows.map((r) => r.par), nines = cleanNines(c.nines, rows.length); // P16: named nines keep their names on the round
  if (nines) rows = rows.map((r, i) => ({ ...r, nine: nines[Math.floor(i / 9)] }));
  const players = golfers.slice(0, 8).map((g, i) => ({ id: `p${i + 1}`, name: g.name.trim().replace(/\s+/g, " ").slice(0, 40), hcp: Math.max(0, Math.min(54, courseHandicap(g.hcpIndex, c, pars))), ...(g.hcpIndex == null ? { hcpSet: false as const } : {}) }));
  const tee = c.teeName || "";
  const nine = c.layout === "front9" ? " · Front 9" : c.layout === "back9" ? " · Back 9" : "";
  const rated = rows.length === 18 || (rows.length === 9 && c.rating != null && c.rating < 50);
  return {
    name: `${(ev.name || leagueName).slice(0, 40)} · ${c.name}${nine}`.slice(0, 80),
    courseName: c.name, courseWhere: c.where || "", courseId: c.id || null, courseLayout: c.layout || (rows.length === 9 ? "9" : "18"), teeName: tee,
    course: rows, tees: [{ name: tee || "Tees", total: rows.reduce((s, r) => s + r.yards, 0), holes: rows }],
    rating: rated ? c.rating ?? null : null, slope: rated ? c.slope ?? null : null, holesPlayed: rows.length, ...(c.teeCategory ? { teeCategory: c.teeCategory } : {}), ...(nines ? { nines } : {}),
    // the event's locked / own / season rules (eventRulesOf)
    formats: FORMATS[eventFormatOf(ev, season)] || FORMATS.net, handicapMode: "perHole", roundType: "league", outing: false,
    players,
    seats: golfers.slice(0, 8).map((g, i) => ({ playerId: `p${i + 1}`, memberId: g.memberId || null, subFor: g.subFor || null, name: players[i].name })),
  };
}

// ---- the golfer's card for a week ----
export type CardState = "none" | "playing" | "ready" | "submitted" | "pending" | "rejected" | "removed";
export interface MyStart { roundCode: string; playerId: string; at: number; by?: string | null; byName?: string | null; group?: string[]; outcome?: "rejected" | "removed" | null; mine?: boolean }
export interface CardView { state: CardState; label: string; detail: string; result?: EventResult | null; pending?: PendingResult | null }
/** progress = the round's own progress for my player when known (thru / holes). */
export function cardStatus(ev: LeagueEvent, meId: string | null, start: MyStart | null | undefined, progress?: { thru: number; holes: number } | null): CardView {
  const r = meId ? ev.results?.[meId] : null;
  const p = meId ? ev.pending?.[meId] : null;
  if (r) return { state: "submitted", label: "Submitted", detail: r.complete ? `Gross ${r.gross} · Net ${r.net}` : `Thru ${r.thru} · Gross ${r.gross}`, result: r };
  if (p) return { state: "pending", label: "Awaiting confirmation", detail: p.reason === "assisted" ? "Club suggestions were available in that round. The commissioner decides if it counts" : p.reason === "offdate" && p.proposedBy !== meId ? "Played off the scheduled date. The commissioner approves it" : p.reason === "unverified" || p.reason === "name_differs" ? "The commissioner confirms this card" : p.proposedBy === meId ? "Waiting for the commissioner" : "A playing partner filed it. Confirm it's yours", pending: p };
  if (!start) return { state: "none", label: "", detail: "" };
  if (start.outcome === "rejected") return { state: "rejected", label: "Not accepted", detail: "The commissioner didn't accept this card. Check the scores, then submit again" };
  if (start.outcome === "removed") return { state: "removed", label: "Removed", detail: "The commissioner removed this card from the week" };
  if (progress && progress.holes > 0 && progress.thru >= progress.holes) return { state: "ready", label: "Card complete", detail: "Saved on the round. Submit it to the league" };
  return { state: "playing", label: "In progress", detail: progress && progress.holes ? (progress.thru ? `Saved · thru ${progress.thru} of ${progress.holes}` : "Saved · not started") : "Saved on the round" };
}

// ---- Overview model ----
export interface DashModel {
  current: LeagueEvent | null;          // the week to act on: today's, else the next open one, else the latest unfinished past one
  window: PlayWindow | null;
  upcoming: LeagueEvent[];              // after `current`
  recent: { ev: LeagueEvent; mine: { pos: string; points: number; display: string } | null; winners: string[] }[];
  me: { pos: string; place: number; total: number; played: number; flight: string; of: number; behind: number | null } | null;
  near: { flight: string; rows: any[] } | null; // a few standings rows around me (or the top)
  scored: number;
}
export function dashModel(events: LeagueEvent[], comp: any, meId: string | null, tz: string | null | undefined, now: number, myStarts: Record<string, MyStart> = {}, play?: { season?: Season | null }): DashModel {
  const today = leagueToday(tz, now);
  const evs = [...events].sort((a, b) => a.date.localeCompare(b.date));
  const open = evs.filter((e) => !e.finalizedAt);
  // Something of mine still to finish on an earlier open week (a started round not yet filed, or a card waiting for
  // my confirmation) comes first; otherwise today's week, else the next one. A past week I simply didn't play
  // doesn't hold the dashboard hostage.
  // LGSCHED9: an event spans its on-time window; a cancelled event is never the one to act on.
  const live = open.filter((e) => e.status !== "cancelled");
  const endOf = (e: LeagueEvent) => onTimeWindow(e).to, startOf = (e: LeagueEvent) => onTimeWindow(e).from;
  const owed = (e: LeagueEvent) => !!meId && endOf(e) < today && (!!e.pending?.[meId] || (!!myStarts[e.id] && !e.results?.[meId]));
  const current = live.find(owed) || live.find((e) => startOf(e) <= today && endOf(e) >= today) || live.find((e) => startOf(e) > today) || null;
  const upcoming = evs.filter((e) => startOf(e) > today && e !== current && !e.finalizedAt && e.status !== "cancelled").slice(0, 3);
  const boards = comp?.boards || {};
  const recent = evs.filter((e) => e.date <= today && e !== current && (Object.keys(e.results || {}).length > 0)).reverse().slice(0, 3).map((e) => {
    const rows: any[] = (boards[e.id] || []).flatMap((b: any) => b.rows);
    const mineRow = meId ? rows.find((r) => r.memberId === meId) : null;
    return { ev: e, mine: mineRow ? { pos: mineRow.pos, points: mineRow.points, display: mineRow.display } : null, winners: rows.filter((r) => r.place === 1).map((r) => (r.isSub ? r.playedBy : r.name)) };
  });
  const st = comp?.standings; const flights: any[] = st?.flights || [];
  let me: DashModel["me"] = null, near: DashModel["near"] = null;
  const fl = flights.find((f) => f.rows.some((r: any) => r.memberId === meId));
  if (fl && st.scoredEvents.length) {
    const i = fl.rows.findIndex((r: any) => r.memberId === meId); const r = fl.rows[i];
    const lead = fl.rows[0];
    me = { pos: r.pos, place: r.place, total: r.total, played: r.played, flight: fl.flight || "", of: fl.rows.length, behind: r.place === 1 ? null : Math.max(0, lead.total - r.total) };
    const lo = Math.max(0, Math.min(i - 1, fl.rows.length - 3));
    near = { flight: fl.flight || "", rows: fl.rows.slice(0, 1).concat(fl.rows.slice(Math.max(1, lo), Math.max(1, lo) + 3)).filter((x: any, k: number, a: any[]) => a.findIndex((y) => y.memberId === x.memberId) === k).slice(0, 4) };
  } else if (flights.length && st?.scoredEvents?.length) {
    near = { flight: flights[0].flight || "", rows: flights[0].rows.slice(0, 3) };
  }
  return { current, window: current ? playWindow(current, tz, now, { season: play?.season || null, exception: meId ? current.exceptions?.[meId] || null : null }) : null, upcoming, recent, me, near, scored: st?.scoredEvents?.length || 0 };
}

export const ordinal = (n: number) => { const s = ["th", "st", "nd", "rd"], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
