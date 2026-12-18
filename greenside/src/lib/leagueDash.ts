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
// LGSCHED9 (parallel) owns makeup / advance play, per-event rules and playing windows wider than the event date. The
// only places that read the window and the event's format are playWindow() and eventFormatOf(); when that
// workstream adds fields, these are the two functions to connect.
import { courseHandicap, localDateIn, validTz, SCORING_FORMATS, type LeagueEvent, type Season, type Member, type ScoringFormat, type EventResult, type PendingResult } from "./leagueCore";

export type WindowState = "open" | "before" | "after" | "final";
export interface PlayWindow { state: WindowState; date: string; today: string }

/** The week's scoring format: its frozen rules once final, else the season's. (LGSCHED9: per-event override.) */
export function eventFormatOf(ev: LeagueEvent, season: Pick<Season, "format">): ScoringFormat {
  const f = (ev.final?.rules?.format || (ev as any).rules?.format || (ev as any).format || season.format) as ScoringFormat;
  return SCORING_FORMATS.some((x) => x.id === f) ? f : season.format;
}
export const formatLabel = (f: string) => SCORING_FORMATS.find((x) => x.id === f)?.label || f;

/** "Today" for the league: its own zone when it has one; otherwise the device/server's UTC date. */
export function leagueToday(tz: string | null | undefined, now: number): string {
  const z = tz ? validTz(tz) : null;
  return (z && localDateIn(now, z)) || new Date(now).toISOString().slice(0, 10);
}

/** Play window of a week. Today the league files a card only when the round was created on the event date (in the
 *  league's zone; leagueCore.checkEligibility), so a start is offered only on that date — a round started on any
 *  other day could never be filed. With no league zone, the date must hold somewhere on earth (same rule). */
export function playWindow(ev: Pick<LeagueEvent, "date" | "finalizedAt">, tz: string | null | undefined, now: number): PlayWindow {
  const z = tz ? validTz(tz) : null;
  const today = leagueToday(tz, now);
  if (ev.finalizedAt) return { state: "final", date: ev.date, today };
  if (z) return { state: today === ev.date ? "open" : today < ev.date ? "before" : "after", date: ev.date, today };
  const d0 = Date.parse(ev.date + "T00:00:00Z");
  if (now >= d0 - 14 * 3600000 && now < d0 + 36 * 3600000) return { state: "open", date: ev.date, today };
  return { state: now < d0 ? "before" : "after", date: ev.date, today };
}

export type BlockCode = "not_member" | "no_course" | "course_incomplete" | "holes_mismatch" | "before" | "after" | "final"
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
  member: (Member & { accountId?: string | null }) | null; acct?: string | null;
  started?: boolean; startCount?: number;
}
/** Why this golfer can't start the week's round now (null = they can). Order: identity first, then the week. */
export function startBlock(x: StartCtx): Block | null {
  const { ev, member } = x;
  if (!member) return { code: "not_member", message: "You run this league but aren't on its roster, so there's no league round to start for you.", recover: "join" };
  if (member.removedAt) return { code: "removed", message: "You're no longer on this league's roster.", recover: "commissioner" };
  if (member.accountId && x.acct && member.accountId !== x.acct) return { code: "account_mismatch", message: "This league spot belongs to a different GS2 account than the one signed in on this phone.", recover: "sign_in" };
  if (!x.season) return { code: "no_season", message: "This week isn't part of a season any more.", recover: "commissioner" };
  if (ev.finalizedAt) return { code: "final", message: "This week is final.", recover: "none" };
  if (ev.results?.[member.id] && !x.started) return { code: "already_filed", message: "Your card for this week is already in.", recover: "none" };
  if ((ev.subs || []).some((s) => s.memberId === member.id)) return { code: "has_substitute", message: "A substitute is playing for you this week.", recover: "commissioner" };
  if (x.started) return null; // resuming is always allowed while the week is open
  const w = playWindow(ev, x.tz, x.now);
  if (w.state === "before") return { code: "before", message: `Play opens ${dayText(ev.date)}.`, recover: "wait" };
  if (w.state === "after") return { code: "after", message: `This week's play date (${dayText(ev.date)}) has passed.`, recover: "commissioner" };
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
  course: { num: number; par: number; si: number; yards: number }[]; tees: { name: string; total: number; holes: { num: number; par: number; si: number; yards: number }[] }[];
  rating: number | null; slope: number | null; holesPlayed: number;
  formats: Record<string, boolean>; handicapMode: "perHole"; roundType: "league"; outing: false;
  players: { id: string; name: string; hcp: number }[];
  seats: { playerId: string; memberId: string | null; subFor: string | null; name: string }[];
}
const FORMATS: Record<ScoringFormat, Record<string, boolean>> = {
  net: { net: true, gross: true }, gross: { gross: true, net: true }, stableford: { stableford: true, gross: true }, match: { net: true, gross: true },
};
/** The ordinary everyday round for this week: nothing league-specific in how it plays (Round.tsx unchanged). */
export function roundPlan(ev: LeagueEvent, season: Season, leagueName: string, golfers: PlanGolfer[], rows: { num: number; par: number; si: number; yards: number }[]): RoundPlan {
  const c = ev.course!;
  const pars = rows.map((r) => r.par);
  const players = golfers.slice(0, 8).map((g, i) => ({ id: `p${i + 1}`, name: g.name.trim().replace(/\s+/g, " ").slice(0, 40), hcp: Math.max(0, Math.min(54, courseHandicap(g.hcpIndex, c, pars))) }));
  const tee = c.teeName || "";
  const nine = c.layout === "front9" ? " · Front 9" : c.layout === "back9" ? " · Back 9" : "";
  const rated = rows.length === 18 || (rows.length === 9 && c.rating != null && c.rating < 50);
  return {
    name: `${(ev.name || leagueName).slice(0, 40)} · ${c.name}${nine}`.slice(0, 80),
    courseName: c.name, courseWhere: c.where || "", courseId: c.id || null, courseLayout: c.layout || (rows.length === 9 ? "9" : "18"), teeName: tee,
    course: rows, tees: [{ name: tee || "Tees", total: rows.reduce((s, r) => s + r.yards, 0), holes: rows }],
    rating: rated ? c.rating ?? null : null, slope: rated ? c.slope ?? null : null, holesPlayed: rows.length,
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
  if (p) return { state: "pending", label: "Awaiting confirmation", detail: p.reason === "unverified" || p.reason === "name_differs" ? "The commissioner confirms this card" : p.proposedBy === meId ? "Waiting for the commissioner" : "A playing partner filed it. Confirm it's yours", pending: p };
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
export function dashModel(events: LeagueEvent[], comp: any, meId: string | null, tz: string | null | undefined, now: number, myStarts: Record<string, MyStart> = {}): DashModel {
  const today = leagueToday(tz, now);
  const evs = [...events].sort((a, b) => a.date.localeCompare(b.date));
  const open = evs.filter((e) => !e.finalizedAt);
  // Something of mine still to finish on an earlier open week (a started round not yet filed, or a card waiting for
  // my confirmation) comes first; otherwise today's week, else the next one. A past week I simply didn't play
  // doesn't hold the dashboard hostage.
  const owed = (e: LeagueEvent) => !!meId && e.date < today && (!!e.pending?.[meId] || (!!myStarts[e.id] && !e.results?.[meId]));
  const current = open.find(owed) || open.find((e) => e.date === today) || open.find((e) => e.date > today) || null;
  const upcoming = evs.filter((e) => e.date > today && e !== current && !e.finalizedAt).slice(0, 3);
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
  return { current, window: current ? playWindow(current, tz, now) : null, upcoming, recent, me, near, scored: st?.scoredEvents?.length || 0 };
}

export const ordinal = (n: number) => { const s = ["th", "st", "nd", "rd"], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
