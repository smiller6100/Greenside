// LGSCHED9 — league / recurring-competition SCHEDULING (pure: no I/O, no DOM). Shared by the League Durable Object
// (authoritative: it regenerates and applies) and the season-setup screen (preview before confirm), so the
// commissioner sees exactly what the server will create.
//
// EVENT-SERIES architecture: a recurring competition (a weekly league, a monthly medal, a flexible-window series)
// is ONE League with a season and a series of events. Each event is a normal LeagueEvent (results, lock, audit,
// finalize) carrying an optional playing WINDOW. Recurring competitions are never modelled as dozens of child
// rounds of the 4-round tournament model; single-day and consecutive-day multi-round tournaments stay as they are.
//
// Calendar arithmetic is done on CIVIL dates ("YYYY-MM-DD") with UTC day numbers, so it is independent of the
// device's zone and of DST (a Monday–Sunday week is always 7 civil days, even the week clocks change). The
// competition's IANA time zone is used only where an INSTANT must become a local date: "today" for the
// competition, and the local date a round was played (leagueCore.localDateIn, DST-correct through Intl).
import type { LeagueEvent } from "./leagueCore";

export type Frequency = "weekly" | "biweekly" | "monthly" | "custom";
// window   any day inside the period counts (flexible weekly / biweekly / monthly window)
// day      one specific day; anything else is advance or makeup play (if the league allows it)
// dayFlex  a specific day, and other days in the same period with the commissioner's approval
export type PlayMode = "window" | "day" | "dayFlex";
export type MonthlyRule = { kind: "day"; day: number } | { kind: "nth"; nth: 1 | 2 | 3 | 4 | -1; weekday: number };
export interface ScheduleConfig {
  frequency: Frequency;
  playMode: PlayMode;
  weekday: number;                 // 0 = Sunday .. 6 = Saturday (weekly / every other week, day modes)
  anchor?: string | null;          // every other week: a date inside the FIRST playing week (default: season start)
  monthly?: MonthlyRule;           // monthly, day modes
  partial: "include" | "skip";     // a first/last period cut short by the season dates (window mode)
  customDates?: string[];          // custom
  skip?: string[];                 // slot keys the commissioner skipped (holidays, course closed, ...)
  holes?: 9 | 18;                  // defaults for every generated event (each event can be changed afterwards)
  course?: any | null;
}
export interface Slot {
  key: string;                     // stable identity of the period (w:2026-06-01, b:..., m:2026-06, c:2026-06-03)
  date: string;                    // the event's date: the set day, or the first day of the window
  windowStart: string; windowEnd: string;
  periodStart: string; periodEnd: string;  // the whole period (week / two weeks / month) clipped to the season
  partial: boolean;                // period cut short by the season start/end
  skipped: boolean;
  label: string;                   // "Week 3", "June", ...
}
export interface PlayPolicy {
  makeup: boolean;                 // rounds played after the event's window may count
  advance: boolean;                // rounds played before the event's window may count
  approval: boolean;               // off-date rounds wait for the commissioner's approval
  maxAdvanceDays: number;          // how far ahead a round may be played (0 = any time in the season)
  makeupDays: number;              // makeup deadline: days after the window closes (0 = until season end)
  withholdAdvance: boolean;        // hide advance-play results from golfers until the event opens
  clubAssist: boolean;             // club suggestions and plays-like numbers allowed in this league's rounds (off unless the commissioner allows them)
}
export const DEFAULT_POLICY: PlayPolicy = { makeup: false, advance: false, approval: true, maxAdvanceDays: 7, makeupDays: 14, withholdAdvance: true, clubAssist: false };
export const DEFAULT_SCHEDULE: ScheduleConfig = { frequency: "weekly", playMode: "window", weekday: 2, partial: "include", holes: 18 };
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const WD_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const MAX_SLOTS = 120;

// ---- civil-date arithmetic (UTC day numbers) ----
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const isDate = (s: unknown): s is string => typeof s === "string" && DATE_RE.test(s) && toDay(s) != null;
export function toDay(s: string): number | null {
  if (!DATE_RE.test(s)) return null;
  const [y, m, d] = s.split("-").map(Number); const t = Date.UTC(y, m - 1, d);
  const back = new Date(t); if (back.getUTCFullYear() !== y || back.getUTCMonth() !== m - 1 || back.getUTCDate() !== d) return null; // 2026-02-30
  return Math.floor(t / 86400000);
}
export const fromDay = (n: number) => new Date(n * 86400000).toISOString().slice(0, 10);
export const addDays = (s: string, n: number) => fromDay((toDay(s) as number) + n);
export const weekdayOf = (s: string) => new Date((toDay(s) as number) * 86400000).getUTCDay();
export const daysBetween = (a: string, b: string) => (toDay(b) as number) - (toDay(a) as number);
export const daysInMonth = (y: number, m1: number) => new Date(Date.UTC(y, m1, 0)).getUTCDate(); // m1 = 1..12
const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (y: number, m1: number, d: number) => `${y}-${pad(m1)}-${pad(d)}`;
/** Monday on or before the date (ISO weeks: Monday–Sunday). */
export const mondayOf = (s: string) => addDays(s, -((weekdayOf(s) + 6) % 7));
const maxD = (a: string, b: string) => (a > b ? a : b), minD = (a: string, b: string) => (a < b ? a : b);
/** The nth (1..4) or last (-1) given weekday of a month; null when that month has no such day. */
export function nthWeekday(y: number, m1: number, weekday: number, nth: number): string | null {
  const dim = daysInMonth(y, m1);
  if (nth === -1) { const last = ymd(y, m1, dim); return addDays(last, -((weekdayOf(last) - weekday + 7) % 7)); }
  const first = ymd(y, m1, 1); const d = 1 + ((weekday - weekdayOf(first) + 7) % 7) + (nth - 1) * 7;
  return d <= dim ? ymd(y, m1, d) : null;
}

// ---- validation (the server applies it to every write) ----
export function cleanSchedule(raw: any, season: { start: string; end: string }): ScheduleConfig | { error: string } {
  const frequency: Frequency = (["weekly", "biweekly", "monthly", "custom"] as const).includes(raw?.frequency) ? raw.frequency : "weekly";
  const playMode: PlayMode = (["window", "day", "dayFlex"] as const).includes(raw?.playMode) ? raw.playMode : "window";
  const wd = Number(raw?.weekday); const weekday = Number.isInteger(wd) && wd >= 0 && wd <= 6 ? wd : DEFAULT_SCHEDULE.weekday;
  const anchor = raw?.anchor && isDate(raw.anchor) ? String(raw.anchor) : null;
  if (anchor && (anchor < season.start || anchor > season.end)) return { error: "The first playing week must be inside the season" };
  let monthly: MonthlyRule | undefined;
  if (raw?.monthly?.kind === "nth") {
    const nth = Number(raw.monthly.nth), w = Number(raw.monthly.weekday);
    if (![1, 2, 3, 4, -1].includes(nth) || !(Number.isInteger(w) && w >= 0 && w <= 6)) return { error: "Choose which weekday of the month" };
    monthly = { kind: "nth", nth: nth as 1, weekday: w };
  } else if (raw?.monthly?.kind === "day" || frequency === "monthly") {
    const d = Number(raw?.monthly?.day ?? 1); if (!(Number.isInteger(d) && d >= 1 && d <= 31)) return { error: "Choose a day of the month between 1 and 31" };
    monthly = { kind: "day", day: d };
  }
  const customDates = Array.isArray(raw?.customDates) ? [...new Set(raw.customDates.map(String).filter(isDate))].sort() as string[] : [];
  if (frequency === "custom") {
    if (!customDates.length) return { error: "Add at least one date" };
    const out = customDates.find((d) => d < season.start || d > season.end); if (out) return { error: `${out} is outside the season` };
  }
  const skip = Array.isArray(raw?.skip) ? [...new Set(raw.skip.map(String).filter((k: string) => /^[wbmc]:[\d-]{7,10}$/.test(k)))].slice(0, 200) as string[] : [];
  const holes = Number(raw?.holes) === 9 ? 9 : 18;
  return { frequency, playMode: frequency === "custom" ? "day" : playMode, weekday, anchor, monthly, partial: raw?.partial === "skip" ? "skip" : "include", customDates: frequency === "custom" ? customDates.slice(0, MAX_SLOTS) : undefined, skip, holes, course: raw?.course ?? null };
}
export function cleanPolicy(raw: any): PlayPolicy {
  const n = (v: any, d: number, max: number) => { const x = Math.floor(Number(v)); return Number.isFinite(x) && x >= 0 && x <= max ? x : d; };
  return {
    makeup: raw?.makeup === true, advance: raw?.advance === true, approval: raw?.approval !== false,
    maxAdvanceDays: n(raw?.maxAdvanceDays, DEFAULT_POLICY.maxAdvanceDays, 366), makeupDays: n(raw?.makeupDays, DEFAULT_POLICY.makeupDays, 366),
    withholdAdvance: raw?.withholdAdvance !== false, clubAssist: raw?.clubAssist === true,
  };
}

// ---- generation ----
/** Every event slot of a season. Nothing is ever generated outside [start, end]. */
export function generateSlots(season: { start: string; end: string }, cfg: ScheduleConfig): Slot[] {
  const { start, end } = season; if (!isDate(start) || !isDate(end) || end < start) return [];
  const skip = new Set(cfg.skip || []); const out: Slot[] = [];
  const push = (key: string, date: string, ws: string, we: string, partial: boolean, ps = ws, pe = we) => {
    if (out.length >= MAX_SLOTS) return;
    out.push({ key, date, windowStart: ws, windowEnd: we, periodStart: ps, periodEnd: pe, partial, skipped: skip.has(key), label: "" });
  };
  if (cfg.frequency === "custom") {
    for (const d of cfg.customDates || []) if (d >= start && d <= end) push("c:" + d, d, d, d, false);
  } else if (cfg.frequency === "weekly" || cfg.frequency === "biweekly") {
    const span = cfg.frequency === "weekly" ? 7 : 14;
    const first = mondayOf(cfg.frequency === "biweekly" && cfg.anchor ? cfg.anchor : start);
    // Every other week: periods are anchored on the first playing week; weeks before the anchor (if any) are not played.
    for (let p = first; p <= end; p = addDays(p, span)) {
      const pe = addDays(p, span - 1);
      if (pe < start) continue;
      const ws = maxD(p, start), we = minD(pe, end), partial = ws !== p || we !== pe;
      const key = (cfg.frequency === "weekly" ? "w:" : "b:") + p;
      if (cfg.playMode === "window") { if (partial && cfg.partial === "skip") continue; push(key, ws, ws, we, partial); }
      else {
        const d = addDays(p, (cfg.weekday + 6) % 7); // the set day in the period's first week
        if (d < start || d > end) continue;          // never outside the season
        push(key, d, cfg.playMode === "dayFlex" ? ws : d, cfg.playMode === "dayFlex" ? we : d, partial, ws, we);
      }
    }
  } else {
    const [sy, sm] = start.split("-").map(Number);
    for (let y = sy, m = sm; ymd(y, m, 1) <= end; m === 12 ? (y++, m = 1) : m++) {
      const ms = ymd(y, m, 1), me = ymd(y, m, daysInMonth(y, m));
      const ws = maxD(ms, start), we = minD(me, end), partial = ws !== ms || we !== me;
      const key = "m:" + ms.slice(0, 7);
      if (cfg.playMode === "window") { if (partial && cfg.partial === "skip") continue; push(key, ws, ws, we, partial); continue; }
      const r = cfg.monthly || { kind: "day", day: 1 };
      // Day 29–31 in a shorter month falls on the month's last day (Feb 28, or Feb 29 in a leap year).
      const d = r.kind === "day" ? ymd(y, m, Math.min(r.day, daysInMonth(y, m))) : nthWeekday(y, m, r.weekday, r.nth);
      if (!d || d < start || d > end) continue;
      push(key, d, cfg.playMode === "dayFlex" ? ws : d, cfg.playMode === "dayFlex" ? we : d, partial, ws, we);
    }
  }
  let n = 0;
  for (const s of out) {
    if (!s.skipped) n++;
    s.label = cfg.frequency === "monthly" ? new Date(Date.UTC(+s.key.slice(2, 6), +s.key.slice(7, 9) - 1, 1)).toLocaleDateString("en-US", { month: "long", timeZone: "UTC" }) : s.skipped ? "Skipped" : `Week ${n}`;
  }
  return out;
}

// ---- regeneration that never overwrites played history ----
// Protected events are never moved, re-dated or removed by regeneration: finalized weeks, weeks holding any card
// (official or awaiting confirmation), weeks whose roster or rules are locked, weeks whose window has already
// closed, and weeks the commissioner edited by hand (custom). Events added by hand (no series key) are always kept.
export type ProtectReason = "finalized" | "has_cards" | "locked" | "past" | "edited" | "manual";
export function protectedReason(ev: LeagueEvent, today: string): ProtectReason | null {
  if (ev.finalizedAt) return "finalized";
  if (Object.keys(ev.results || {}).length || Object.keys(ev.pending || {}).length) return "has_cards";
  if (ev.lock || ev.rulesLock) return "locked";
  if ((ev.windowEnd || ev.date) < today) return "past";
  if (!ev.seriesKey) return "manual";
  if (ev.edited) return "edited";
  return null;
}
export interface RegenPlan {
  create: Slot[];
  update: { id: string; slot: Slot }[];
  remove: { id: string; date: string; name?: string }[];
  keep: { id: string; date: string; name?: string; why: ProtectReason }[];
  covered: Slot[];               // new slots not created because a kept event already covers that period
}
const overlaps = (a: { windowStart: string; windowEnd: string }, b: { windowStart: string; windowEnd: string }) => a.windowStart <= b.windowEnd && b.windowStart <= a.windowEnd;
export const evWindow = (e: Pick<LeagueEvent, "date" | "windowStart" | "windowEnd">) => ({ windowStart: e.windowStart || e.date, windowEnd: e.windowEnd || e.date });
export function planRegeneration(existing: LeagueEvent[], slots: Slot[], today: string): RegenPlan {
  const plan: RegenPlan = { create: [], update: [], remove: [], keep: [], covered: [] };
  const want = slots.filter((s) => !s.skipped); const byKey = new Map(want.map((s) => [s.key, s]));
  const kept: LeagueEvent[] = [];
  for (const e of existing) {
    const why = protectedReason(e, today);
    const slot = e.seriesKey ? byKey.get(e.seriesKey) : undefined;
    if (why) { plan.keep.push({ id: e.id, date: e.date, name: e.name, why }); kept.push(e); if (slot) byKey.delete(slot.key); continue; }
    if (slot) {
      byKey.delete(slot.key); kept.push(e);
      const w = evWindow(e);
      if (e.date !== slot.date || w.windowStart !== slot.windowStart || w.windowEnd !== slot.windowEnd) plan.update.push({ id: e.id, slot });
    } else plan.remove.push({ id: e.id, date: e.date, name: e.name });
  }
  for (const s of want) {
    if (!byKey.has(s.key)) continue;
    // A kept (played / hand-made) event already occupying this period: never create a second event beside it.
    const period = { windowStart: s.periodStart, windowEnd: s.periodEnd };
    if (kept.some((e) => !e.status && protectedReason(e, today) && overlaps(evWindow(e), period))) { plan.covered.push(s); continue; }
    plan.create.push(s);
  }
  return plan;
}

// ---- which event a round counts for, and how ----
export type Timing = "ontime" | "flex" | "advance" | "makeup";
export interface PlayException { from: string; to: string; by: string; at: number; reason: string }
export interface PlayCheck { ok: boolean; timing?: Timing; needsApproval?: boolean; error?: string; message?: string }
const fmt = (d: string) => new Date((toDay(d) as number) * 86400000).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
/** The on-time window of an event: its window for "window" / "dayFlex" events, else the single event date. */
export function onTimeWindow(ev: Pick<LeagueEvent, "date" | "windowStart" | "windowEnd" | "playMode">): { from: string; to: string } {
  const w = evWindow(ev);
  return ev.playMode === "day" || !ev.playMode && !ev.windowStart ? { from: ev.date, to: ev.date } : ev.playMode === "dayFlex" ? { from: ev.date, to: ev.date } : { from: w.windowStart, to: w.windowEnd };
}
/** The latest date a makeup round may be played (null = makeup not allowed). */
export function makeupDeadline(ev: Pick<LeagueEvent, "date" | "windowStart" | "windowEnd" | "playMode">, p: PlayPolicy, seasonEnd: string): string | null {
  if (!p.makeup) return null; const end = evWindow(ev).windowEnd;
  return p.makeupDays > 0 ? minD(addDays(end, p.makeupDays), seasonEnd) : seasonEnd;
}
/** The earliest date an advance round may be played (null = advance play not allowed). */
export function advanceFrom(ev: Pick<LeagueEvent, "date" | "windowStart" | "windowEnd" | "playMode">, p: PlayPolicy, seasonStart: string): string | null {
  if (!p.advance) return null; const st = evWindow(ev).windowStart;
  return p.maxAdvanceDays > 0 ? maxD(addDays(st, -p.maxAdvanceDays), seasonStart) : seasonStart;
}
/**
 * Classify the local date a round was played against an event and the league's makeup/advance policy.
 * Transparent: every refusal says exactly why. A per-golfer exception (granted by the commissioner, audited)
 * makes that golfer's date range count without further approval.
 */
export function classifyPlay(played: string, ev: LeagueEvent, p: PlayPolicy, season: { start: string; end: string }, ex?: PlayException | null): PlayCheck {
  if (ev.status === "cancelled") return { ok: false, error: "cancelled", message: "This event was cancelled. Rounds can't count for it." };
  if (!isDate(played)) return { ok: false, error: "date_mismatch", message: "This round's play date is unknown." };
  const w = evWindow(ev), on = onTimeWindow(ev);
  if (played >= on.from && played <= on.to) return { ok: true, timing: "ontime", needsApproval: false };
  if (ex && played >= ex.from && played <= ex.to) return { ok: true, timing: played < on.from ? "advance" : "makeup", needsApproval: false };
  if (ev.playMode === "dayFlex" && played >= w.windowStart && played <= w.windowEnd) return { ok: true, timing: "flex", needsApproval: true };
  if (played < w.windowStart) {
    const from = advanceFrom(ev, p, season.start);
    if (!from) return { ok: false, error: "advance_off", message: `This round was played ${fmt(played)}, before the event (${fmt(on.from)}). This league doesn't allow playing ahead.` };
    if (played < from) return { ok: false, error: "advance_too_early", message: `Rounds for this event can be played ahead from ${fmt(from)}. This one was played ${fmt(played)}.` };
    return { ok: true, timing: "advance", needsApproval: p.approval };
  }
  if (played > on.to) {
    const last = makeupDeadline(ev, p, season.end);
    if (!last) return { ok: false, error: "makeup_off", message: `This round was played ${fmt(played)}, after the event (${fmt(on.to)}). This league doesn't allow makeup rounds.` };
    if (played > last) return { ok: false, error: "makeup_late", message: `The makeup deadline for this event was ${fmt(last)}. This round was played ${fmt(played)}.` };
    return { ok: true, timing: "makeup", needsApproval: p.approval };
  }
  // Inside a dayFlex window is handled above; a "day" event's window equals its date.
  return { ok: false, error: "date_mismatch", message: "This round wasn't played on the event date." };
}
/**
 * The ONE event a round played on `played` counts for when the golfer didn't name one: only an event whose
 * on-time window holds that date. Makeup / advance play is never assigned implicitly — the golfer names the event.
 */
export function eventsOnDate(events: LeagueEvent[], played: string): LeagueEvent[] {
  return events.filter((e) => e.status !== "cancelled" && (() => { const on = onTimeWindow(e); const w = evWindow(e); return (played >= on.from && played <= on.to) || (e.playMode === "dayFlex" && played >= w.windowStart && played <= w.windowEnd); })());
}
/** Has the event's playing window opened (competition-local today)? Advance results stay hidden until then. */
export const eventOpen = (ev: Pick<LeagueEvent, "date" | "windowStart" | "windowEnd">, today: string) => evWindow(ev).windowStart <= today;

/** A one-line description of a schedule for summaries ("Weekly · any day Mon–Sun", "Every Tuesday", ...). */
export function describeSchedule(c: ScheduleConfig): string {
  const wd = WEEKDAYS[c.weekday];
  if (c.frequency === "custom") return `${(c.customDates || []).length} chosen dates`;
  if (c.frequency === "monthly") {
    if (c.playMode === "window") return "Monthly · any day that month";
    const r = c.monthly || { kind: "day", day: 1 };
    const day = r.kind === "day" ? `day ${r.day}` : `${r.nth === -1 ? "last" : ["", "first", "second", "third", "fourth"][r.nth]} ${WEEKDAYS[r.weekday]}`;
    return `Monthly · ${day}${c.playMode === "dayFlex" ? ", flexible" : ""}`;
  }
  const every = c.frequency === "weekly" ? "Weekly" : "Every other week";
  return c.playMode === "window" ? `${every} · any day ${c.frequency === "weekly" ? "Mon–Sun" : "in the two weeks"}` : `${every} · ${wd}${c.playMode === "dayFlex" ? ", flexible" : ""}`;
}
