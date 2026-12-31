// The club's report for one day, week or month (Package 18): what happened, what each figure rests on, and what is missing. Made from what the club's pace report
// (lib/paceReport) and the course's own log (worker/courseToday.ts) already hold; nothing is stored for it. The screen, the paper and the file show the same lines.
import { fmtDuration, SOURCE_LABEL } from "./pace";
import { CART, COND, MARK, type CartRule, type Cond, type MarkKind } from "./courseToday";
import type { PaceReport } from "./paceReport";

export type Span = "day" | "week" | "month";
/** Fewer than this many timed rounds or groups: no figure. */
export const OPS_MIN = 5;
const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
/** The days of the span that holds `at`, on this device's calendar. A week runs Monday to Sunday, so that a weekend stays whole. */
export function spanOf(span: Span, at: Date): { from: Date; to: Date; label: string } {
  const d = midnight(at), y = d.getFullYear(), m = d.getMonth(), from = span === "month" ? new Date(y, m, 1) : span === "week" ? new Date(y, m, d.getDate() - ((d.getDay() + 6) % 7)) : d;
  const next = span === "month" ? new Date(y, m + 1, 1) : new Date(from.getFullYear(), from.getMonth(), from.getDate() + (span === "week" ? 7 : 1)), last = new Date(next.getTime() - 1), f = (x: Date, o: Intl.DateTimeFormatOptions) => x.toLocaleDateString(undefined, o);
  return { from, to: last, label: span === "month" ? f(from, { month: "long", year: "numeric" }) : span === "day" ? f(from, { weekday: "short", month: "short", day: "numeric", year: "numeric" }) : `${f(from, { month: "short", day: "numeric" })} \u2013 ${f(last, { month: "short", day: "numeric", year: "numeric" })}` };
}
export const step = (span: Span, at: Date, n: number): Date => { const { from } = spanOf(span, at); return span === "month" ? new Date(from.getFullYear(), from.getMonth() + n, 1) : new Date(from.getFullYear(), from.getMonth(), from.getDate() + n * (span === "week" ? 7 : 1)); };

export type Line = { label: string; value: string | null; /** what it rests on, or why there is no figure */ note: string };
export type Ops = { facts: Line[]; pace: Line[]; slow: Line[]; events: { name: string; kind: string; at: number | null; groups: number; golfers: number; finished: number; round: number | null }[]; setup: { at: number; course: string; text: string }[] | null; missing: string[] };
const n = (x: number, w: string) => `${x.toLocaleString()} ${w}${x === 1 ? "" : "s"}`;
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** One line of the course's log in plain words; null for what is counted instead (pins, tasks). */
export function logWords(what: string): string | null {
  let m: RegExpMatchArray | null;
  if ((m = what.match(/^(pin|green|tee|closed)( off)? (.+)$/))) return m[1] === "pin" ? null : m[1] === "closed" ? `Hole ${m[3]} ${m[2] ? "reopened" : "closed"}` : `${MARK[m[1] as MarkKind]} on ${m[3]}${m[2] ? " ended" : ""}`;
  if ((m = what.match(/^carts (\w+)$/))) return m[1] === "anywhere" ? "Cart rule ended" : CART[m[1] as CartRule] || null;
  if ((m = what.match(/^(\w+) (on|off)$/)) && m[1] in COND) return `${COND[m[1] as Cond]}${m[2] === "off" ? " ended" : ""}`;
  if (what.startsWith("notice: ")) return `Notice: ${what.slice(8)}`; return what === "notice off" ? "Notice ended" : null;
}

export function buildOps(rep: PaceReport, setup: { course: string; log: [number, string][] }[] | null | undefined, capped?: { shown: number; of: number } | null): Ops {
  const ev = rep.events as any[], sum = (k: string) => ev.reduce((t, e) => t + (Number(e[k]) || 0), 0), groups = sum("groups"), c = rep.coverage, missing: string[] = [];
  const day = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
  const facts: Line[] = [
    { label: "Events and rounds", value: String(ev.length), note: ev.length ? Object.entries(ev.reduce((a: Record<string, number>, e) => { a[e.srcLabel || SOURCE_LABEL[e.src as keyof typeof SOURCE_LABEL]] = (a[e.srcLabel || SOURCE_LABEL[e.src as keyof typeof SOURCE_LABEL]] || 0) + 1; return a; }, {})).map(([k, v]) => `${k} ${v}`).join(", ") : "" },
    { label: "Groups", value: String(groups), note: groups ? `${sum("finished")} finished` : "" },
    { label: "Golfers in GS2", value: String(sum("golfers")), note: "" },
  ];
  const need = (have: number, w: string) => (have ? `${have} of ${OPS_MIN} ${w} needed` : `No timed ${w}`);
  const pace: Line[] = [
    { label: "Median round", value: rep.rounds.n >= OPS_MIN && rep.rounds.medianMin != null ? fmtDuration(rep.rounds.medianMin) : null, note: rep.rounds.n >= OPS_MIN ? `${n(rep.rounds.n, "round")}, target ${fmtDuration(rep.rounds.targetMin18)}` : need(rep.rounds.n, "rounds") },
    { label: "Waiting per round (estimate)", value: rep.playWait.n >= OPS_MIN && rep.playWait.medianWaitMin != null ? `${Math.round(rep.playWait.medianWaitMin)} min` : null, note: rep.playWait.n >= OPS_MIN ? n(rep.playWait.n, "group") : need(rep.playWait.n, "groups") },
    { label: "Ranger contacts", value: String(rep.ranger.contacts), note: rep.ranger.evaluated ? `${rep.ranger.improved} of ${rep.ranger.evaluated} groups faster after it` : "" },
  ];
  const slow = rep.holes.filter((h) => h.n >= OPS_MIN && (h.overMin || 0) >= 1).sort((a, b) => (b.overMin || 0) - (a.overMin || 0)).slice(0, 5).map((h) => ({ label: `Hole ${h.pid.includes(":") ? h.pid.split(":").join(" ") : h.num}`, value: `${(h.medianMin || 0).toFixed(0)} min`, note: `${(h.overMin || 0).toFixed(0)} over its target, ${n(h.n, "group")}` }));
  let lines: Ops["setup"] = null;
  if (setup) {
    lines = []; const many = setup.length > 1; let pins = 0, tasks = 0; const days = new Set<string>();
    for (const s of setup) for (const [at, what] of s.log) { if (/^pin \S/.test(what) && !what.startsWith("pin off")) { pins++; days.add(day(at)); continue; } if (what.startsWith("task done: ")) { tasks++; continue; } const t = logWords(what); if (t) lines.push({ at, course: many ? s.course : "", text: t }); }
    facts.push({ label: "Pins set", value: String(pins), note: pins ? `On ${n(days.size, "day")}` : "" }, { label: "Tasks done", value: String(tasks), note: "" });
  }
  if (ev.length) missing.push("Golfers who did not use GS2 are not in this report.");
  if (groups > c.measuredGroups) missing.push(`${n(groups - c.measuredGroups, "group")} of ${groups} without hole times.`);
  if (c.batchShare) missing.push(`${Math.round(c.batchShare * 100)}% of the holes were entered together and are not timed.`);
  if (capped) missing.push(`Only the latest ${capped.shown} of ${capped.of} events are counted.`);
  return { facts, pace, slow, setup: lines, missing, events: [...ev].sort((a, b) => (a.startsAt || 0) - (b.startsAt || 0)).map((e) => ({ name: e.name, kind: e.srcLabel, at: e.startsAt, groups: e.groups, golfers: e.golfers || 0, finished: e.finished || 0, round: e.medianRoundMin })) };
}

/** A spreadsheet must read a name as text, whatever it begins with. */
const cell = (x: string | number | null | undefined) => { let s = x == null ? "" : String(x); if (/^[=+\-@\t\r]/.test(s) && typeof x !== "number") s = "'" + s; return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export function opsCsv(club: string, period: string, o: Ops): string {
  const t = (x: number | null) => (x == null ? "" : new Date(x).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" })), rows: (string | number | null)[][] = [["Club", club], ["Period", period], [], ["Figure", "Value", "Based on"], ...[...o.facts, ...o.pace, ...o.slow].map((l) => [l.label, l.value ?? "Not enough yet", l.note]),
    [], ["Event or round", "Kind", "Start", "Groups", "Golfers in GS2", "Groups finished", "Median round (min)"], ...o.events.map((e) => [e.name, e.kind, t(e.at), e.groups, e.golfers, e.finished, e.round]),
    ...(o.setup?.length ? [[], ["Course setup", "When", "Course"], ...o.setup.map((s) => [s.text, t(s.at), s.course])] : []), ...(o.missing.length ? [[], ["Not in this report"], ...o.missing.map((m) => [m])] : [])];
  return "\ufeff" + rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}
