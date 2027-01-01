// P18 M6 — "Repeat" for an outing: on which days, in the event's own time zone. One rule for the preview on the screen and for the server.
import { toDatetimeLocalInTz, datetimeLocalToUtc } from "./tz";
export type Every = "week" | "2weeks" | "month";
export const EVERY: { k: Every; label: string }[] = [{ k: "week", label: "Every week" }, { k: "2weeks", label: "Every two weeks" }, { k: "month", label: "Every month" }];
export const MOST = 12;
const DAY = 86400000, day = (d: Date) => d.toISOString().slice(0, 10);
/** The local days after `from` ("YYYY-MM-DD"). Monthly keeps the weekday ("the second Friday"); a fifth one that a month lacks is its last. */
export function repeatDays(from: string, every: Every, times: number): string[] {
  const a = new Date(from + "T12:00:00Z"); if (!/^\d{4}-\d\d-\d\d$/.test(from) || isNaN(+a) || !Number.isInteger(times) || times < 1 || times > MOST) return [];
  if (every !== "month") return Array.from({ length: times }, (_, i) => day(new Date(+a + (i + 1) * (every === "week" ? 7 : 14) * DAY)));
  const nth = Math.ceil(a.getUTCDate() / 7), wd = a.getUTCDay();
  return Array.from({ length: times }, (_, i) => {
    const y = a.getUTCFullYear(), m = a.getUTCMonth() + i + 1, first = new Date(Date.UTC(y, m, 1, 12)), len = new Date(Date.UTC(y, m + 1, 0, 12)).getUTCDate();
    let d = 1 + ((wd - first.getUTCDay() + 7) % 7) + (nth - 1) * 7; while (d > len) d -= 7;
    return day(new Date(Date.UTC(y, m, d, 12)));
  });
}
/** The starts: the same time by the clock of the event's zone, also across the change of summer time. */
export function repeatStarts(startsAt: number, tz: string, every: Every, times: number): number[] {
  const at = toDatetimeLocalInTz(startsAt, tz); return repeatDays(at.slice(0, 10), every, times).map((d) => datetimeLocalToUtc(d + at.slice(10), tz)!);
}
/** A list of events as staff look for them: what comes next first, then what has no day yet, then what is over, the latest first. */
export function nextFirst<T extends { startsAt?: number | null }>(list: T[], now: number): T[] {
  const due = now - DAY / 2, key = (e: T): [number, number] => (!e.startsAt ? [1, 0] : e.startsAt >= due ? [0, e.startsAt] : [2, -e.startsAt]);
  return list.map((e, i) => ({ e, i, k: key(e) })).sort((a, b) => a.k[0] - b.k[0] || a.k[1] - b.k[1] || a.i - b.i).map((x) => x.e);
}
