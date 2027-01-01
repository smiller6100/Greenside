// The club's report for one day, week or month (Package 18): what happened, what each figure rests on, and what is missing. Made from what the club's pace report
// (lib/paceReport) and the course's own log (worker/courseToday.ts) already hold; nothing is stored for it. The screen, the paper and the file show the same lines.
import { fmtDuration, SOURCE_LABEL } from "./pace";
import { CART, COND, MARK, type CartRule, type Cond, type MarkKind } from "./courseToday";
import { REPORT_MIN, type Before, type PaceReport } from "./paceReport";
import { dayIn, deviceTz, midnightIn } from "./tz";

export type Span = "day" | "week" | "month";
/** Fewer than this many timed rounds or groups: no figure. */
export const OPS_MIN = REPORT_MIN;
/** The days of the span that holds `at`, where the club is (`tz`; the device's own zone until the club has one). A week runs Monday to Sunday, so that a weekend stays whole. */
export function spanOf(span: Span, at: Date, tz = deviceTz()): { from: Date; to: Date; label: string } {
  const { y, m, d } = dayIn(at.getTime(), tz), wd = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7, d0 = span === "month" ? 1 : span === "week" ? d - wd : d, n = span === "day" ? 1 : 7;
  const from = midnightIn(y, m, d0, tz), last = (span === "month" ? midnightIn(y, m + 1, 1, tz) : midnightIn(y, m, d0 + n, tz)) - 1, f = (x: number, o: Intl.DateTimeFormatOptions) => new Date(x).toLocaleDateString(undefined, { ...o, timeZone: tz });
  return { from: new Date(from), to: new Date(last), label: span === "month" ? f(from, { month: "long", year: "numeric" }) : span === "day" ? f(from, { weekday: "short", month: "short", day: "numeric", year: "numeric" }) : `${f(from, { month: "short", day: "numeric" })} \u2013 ${f(last, { month: "short", day: "numeric", year: "numeric" })}` };
}
export const step = (span: Span, at: Date, n: number, tz = deviceTz()): Date => { const { y, m, d } = dayIn(spanOf(span, at, tz).from.getTime(), tz); return new Date(span === "month" ? midnightIn(y, m + n, 1, tz) : midnightIn(y, m, d + n * (span === "week" ? 7 : 1), tz)); };

/** The span a report is set beside: a day beside the same day a week earlier, a week and a month beside the one before. While the span is still going on, only as far as it has come. */
export function besideOf(span: Span, at: Date, now: number, tz = deviceTz()): { from: number; to: number; words: string } {
  const s = spanOf(span, at, tz), w = spanOf(span, step(span, at, span === "day" ? -7 : -1, tz), tz), open = now < s.to.getTime(), to = open ? Math.min(w.to.getTime(), w.from.getTime() + Math.max(0, now - s.from.getTime())) : w.to.getTime();
  return { from: w.from.getTime(), to, words: `${open ? "by the same time " : ""}${span === "day" ? "a week earlier" : `the ${span} before`}` };
}
/** When most groups went out: the day of the week and the hour. Said only for five groups or more, and when one stands out. */
export function busiest(outs: Record<string, number> | undefined, span: Span, tz: string): Line[] {
  const l = Object.entries(outs || {}).map(([t, c]) => [Number(t), c] as const), all = l.reduce((t, [, c]) => t + c, 0), out: Line[] = []; if (all < OPS_MIN) return out;
  const top = (key: (t: number) => string) => { const m = new Map<string, number>(); for (const [t, c] of l) m.set(key(t), (m.get(key(t)) || 0) + c); const s = [...m].sort((a, b) => b[1] - a[1]); return s.length > 1 && s[0][1] > s[1][1] ? s[0] : null; }, f = (t: number, o: Intl.DateTimeFormatOptions) => new Date(t).toLocaleString(undefined, { ...o, timeZone: tz });
  const d = span === "day" ? null : top((t) => f(t, { weekday: "long" })), h = top((t) => f(t, { hour: "numeric" }));
  if (d) out.push({ label: "Busiest day", value: d[0], note: `${d[1]} of ${all} groups` }); if (h) out.push({ label: "Busiest hour", value: h[0], note: `${h[1]} of ${all} groups went out` }); return out;
}

export type Line = { label: string; value: string | null; /** what it rests on, or why there is no figure */ note: string };
export type Ops = { facts: Line[]; pace: Line[]; /** how the times came about: entered, seen by staff, or estimated */ basis: string; slow: Line[]; events: { name: string; kind: string; at: number | null; groups: number; played: number; golfers: number; finished: number; round: number | null; rounds: number; /** beside the day before it, for a repeated outing */ than: string }[]; setup: { at: number; course: string; text: string }[] | null; missing: string[] };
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

export function buildOps(rep: PaceReport, setup: { course: string; log: [number, string][] }[] | null | undefined, capped?: { shown: number; of: number } | null, more: { tz?: string; unsure?: number; both?: boolean; span?: Span; before?: Before | null; beside?: string } = {}): Ops {
  const was = more.before && more.before.played > 0 ? more.before : null, beside = (x: number | string | null, note: string) => (was && x != null ? [note, `${typeof x === "number" ? x.toLocaleString() : x} ${more.beside}`].filter(Boolean).join("; ") : note);
  const ev = rep.events as any[], sum = (k: string) => ev.reduce((t, e) => t + (Number(e[k]) || 0), 0), groups = sum("groups"), played = sum("played"), c = rep.coverage, p = rep.people, missing: string[] = [], tz = more.tz || deviceTz();
  const day = (t: number) => { const d = dayIn(t, tz); return `${d.y}-${d.m}-${d.d}`; }, ids = (l: any[]) => new Set(l.map((e) => e.id || e.key || e.code)).size, kinds = [...new Set(ev.map((e) => e.src))].map((s) => `${SOURCE_LABEL[s as keyof typeof SOURCE_LABEL]} ${ids(ev.filter((e) => e.src === s))}`), none = groups > 0 && !played; // on the tee sheet, and not one score: what happened is not known, and that is not zero
  const facts: Line[] = [
    { label: "Events and rounds", value: String(ids(ev)), note: beside(was?.events ?? null, kinds.join(", ")) },
    { label: "Groups", value: none ? null : String(played), note: none ? `${n(groups, "group")} set, no scores` : beside(was?.played ?? null, played ? `${sum("finished")} finished` : "") },
    { label: "Player visits", value: none ? null : String(p.visits), note: p.visits ? (was ? beside(was.visits, "") : "One for each golfer in each round") : "" },
    ...(p.visits ? [{ label: "Different golfers", value: p.known + p.guests ? (p.guests && ids(ev) > 1 ? "Up to " : "") + String(p.known + p.guests) : null, note: [p.guests ? `${p.guests} without an account, counted once in each event` : "", p.shared ? `${n(p.shared, "visit")} in shared rounds not included` : ""].filter(Boolean).join("; ") }] : []),
    ...(was?.back ? [{ label: "Came back", value: `${was.back.n} of ${was.back.of}`, note: `Golfers with an account who also played ${more.beside!.replace("by the same time ", "")}` }] : []),
    ...busiest(rep.outs, more.span || "day", tz),
  ];
  const need = (have: number, w: string) => (have ? `${have} of ${OPS_MIN} ${w} needed` : `No timed ${w}`), has = (x: number, v: number | null) => x >= OPS_MIN && v != null;
  const pace: Line[] = [
    ...(rep.rounds.n || !rep.nine.n ? [{ label: "Median round", value: has(rep.rounds.n, rep.rounds.medianMin) ? fmtDuration(rep.rounds.medianMin!) : null, note: has(rep.rounds.n, rep.rounds.medianMin) ? `${n(rep.rounds.n, "round")}, target ${fmtDuration(rep.rounds.targetMin18)}${was?.round.medianMin != null ? `; ${fmtDuration(was.round.medianMin)} ${more.beside}` : ""}` : need(rep.rounds.n, "rounds") }] : []),
    ...(rep.nine.n ? [{ label: "Median nine holes", value: has(rep.nine.n, rep.nine.medianMin) ? fmtDuration(rep.nine.medianMin!) : null, note: has(rep.nine.n, rep.nine.medianMin) ? `${n(rep.nine.n, "round")}, target ${fmtDuration(rep.nine.targetMin)}` : need(rep.nine.n, "rounds") }] : []),
    { label: "Waiting per round (estimate)", value: has(rep.playWait.n, rep.playWait.medianWaitMin) ? `${Math.round(rep.playWait.medianWaitMin!)} min` : null, note: has(rep.playWait.n, rep.playWait.medianWaitMin) ? beside(was?.wait.medianWaitMin != null ? `${Math.round(was.wait.medianWaitMin)} min` : null, n(rep.playWait.n, "group")) : need(rep.playWait.n, "groups") },
    { label: "Ranger contacts", value: String(rep.ranger.contacts), note: rep.ranger.evaluated >= OPS_MIN ? `${rep.ranger.improved} of ${rep.ranger.evaluated} groups faster after it` : "" },
  ];
  const b = rep.rounds.basis, a = c.arrivals, holesT = a.score + a.gps + a.start, basis = [b.finishScore + b.finishStaff ? `Rounds are timed from ${[b.startStaff && `a start seen by staff (${b.startStaff})`, b.startTee && `the tee time or a phone (${b.startTee})`].filter(Boolean).join(" or ")} to ${[b.finishScore && `the last score (${b.finishScore})`, b.finishStaff && `a finish seen by staff (${b.finishStaff})`].filter(Boolean).join(" or ")}.` : "", holesT ? `Holes are timed from ${[a.score && `scores (${a.score.toLocaleString()})`, a.gps + a.start && `phone location (${(a.gps + a.start).toLocaleString()})`].filter(Boolean).join(" and ")}.` : ""].filter(Boolean).join(" ");
  const slow = rep.holes.filter((h) => has(h.n, h.medianMin) && (h.overMin || 0) >= 1).sort((a, b) => (b.overMin || 0) - (a.overMin || 0)).slice(0, 5).map((h) => ({ label: `Hole ${h.pid.includes(":") ? h.pid.split(":").join(" ") : h.num}`, value: `${(h.medianMin || 0).toFixed(0)} min`, note: `${(h.overMin || 0).toFixed(0)} over its target, ${n(h.n, "group")}` }));
  let lines: Ops["setup"] = null;
  if (setup) {
    lines = []; const many = setup.length > 1; let pins = 0, tasks = 0; const days = new Set<string>();
    for (const s of setup) for (const [at, what] of s.log) { if (/^pin \S/.test(what) && !what.startsWith("pin off")) { pins++; days.add(day(at)); continue; } if (what.startsWith("task done: ")) { tasks++; continue; } const t = logWords(what); if (t) lines.push({ at, course: many ? s.course : "", text: t }); }
    facts.push({ label: "Pins set", value: String(pins), note: pins ? `On ${n(days.size, "day")}` : "" }, { label: "Tasks done", value: String(tasks), note: "" });
  }
  if (ev.length) missing.push("Golfers who did not use GS2 are not in this report.");
  if (groups > played && played) missing.push(`${n(groups - played, "group")} on a tee sheet without a score or a start.`);
  if (played > c.measuredGroups) missing.push(`${n(played - c.measuredGroups, "group")} of ${played} without hole times.`);
  if (c.batchShare) missing.push(`${Math.round(c.batchShare * 100)}% of the holes were entered together and are not timed.`);
  if (more.unsure) missing.push(`${n(more.unsure, "group")} may be counted twice${more.both ? ", here or in the days beside it" : " in this report"}: the same golfers in two rounds at the same time.`);
  if (capped) missing.push(`Only the latest ${capped.shown} of ${capped.of} events are counted.`);
  return { facts, pace, basis, slow, setup: lines, missing, events: [...ev].sort((a, b) => (a.startsAt || 0) - (b.startsAt || 0)).map((e) => ({ name: e.name, kind: e.srcLabel, at: e.startsAt, groups: e.groups, played: e.played, golfers: e.golfers || 0, finished: e.finished || 0, round: (e.roundN || 0) >= OPS_MIN ? e.medianRoundMin : null, rounds: e.roundN || 0, than: ((l) => (l && e.played ? `${n(e.golfers || 0, "golfer")}, ${e.golfers === l.golfers ? "as many as" : `${Math.abs(e.golfers - l.golfers)} ${e.golfers > l.golfers ? "more" : "fewer"} than`} ${l.at ? new Date(l.at).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: tz }) : "last time"}` : ""))(more.before?.last?.[e.code]) })) };
}

/** A spreadsheet must read a name as text, whatever it begins with. */
const cell = (x: string | number | null | undefined) => { let s = x == null ? "" : String(x); if (/^[=+\-@\t\r]/.test(s) && typeof x !== "number") s = "'" + s; return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export function opsCsv(club: string, period: string, o: Ops, tz = deviceTz()): string {
  const t = (x: number | null) => (x == null ? "" : new Date(x).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short", timeZone: tz })), rows: (string | number | null)[][] = [["Club", club], ["Period", period], ["Time zone", tz], [], ["Figure", "Value", "Based on"], ...[...o.facts, ...o.pace, ...o.slow].map((l) => [l.label, l.value ?? "Not enough yet", l.note]),
    [], ["Event or round", "Kind", "Start", "Groups set", "Groups played", "Player visits", "Groups finished", "Timed rounds", "Median round (min)"], ...o.events.map((e) => [e.name, e.kind, t(e.at), e.groups, e.played || "Not recorded", e.played ? e.golfers : "Not recorded", e.played ? e.finished : "Not recorded", e.rounds, e.round ?? "Not enough yet"]),
    ...(o.basis ? [[], ["How it was timed"], [o.basis]] : []), ...(o.setup?.length ? [[], ["Course setup", "When", "Course"], ...o.setup.map((s) => [s.text, t(s.at), s.course])] : []), ...(o.missing.length ? [[], ["Not in this report"], ...o.missing.map((m) => [m])] : [])];
  return "\ufeff" + rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}
