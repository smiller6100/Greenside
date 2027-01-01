// Event time-zone helpers. An event's start is stored as a UTC epoch (startsAt) PLUS the IANA zone it
// was entered in (tz). A 9 AM America/Chicago outing stays 9 AM Central no matter the viewer's device.
// DST-correct, no dependencies — uses Intl only.

// Offset (ms) of a UTC instant in a zone: (wall-clock shown in zone) − (UTC).
function zoneOffsetMs(utcMs: number, tz: string): number {
  const dtf = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const p: Record<string, string> = {};
  for (const part of dtf.formatToParts(new Date(utcMs))) if (part.type !== "literal") p[part.type] = part.value;
  const asUTC = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return asUTC - utcMs;
}

// A wall-clock time interpreted IN zone `tz` → UTC epoch ms. Resolves across DST boundaries.
export function zonedWallClockToUtc(y: number, mo: number, d: number, h: number, mi: number, tz: string): number {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const off1 = zoneOffsetMs(guess, tz);
  let utc = guess - off1;
  const off2 = zoneOffsetMs(utc, tz);
  if (off2 !== off1) utc = guess - off2; // re-resolve when the guess fell on the other side of a DST shift
  return utc;
}

// A UTC epoch → the wall-clock an <input type="datetime-local"> should show for zone `tz`.
export function toDatetimeLocalInTz(utcMs: number, tz: string): string {
  const dtf = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  const p: Record<string, string> = {};
  for (const part of dtf.formatToParts(new Date(utcMs))) if (part.type !== "literal") p[part.type] = part.value;
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

// Parse a datetime-local string's wall-clock as zone `tz` → UTC epoch (or null if malformed).
export function datetimeLocalToUtc(s: string, tz: string): number | null {
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) return null;
  return zonedWallClockToUtc(+m[1], +m[2], +m[3], +m[4], +m[5], tz);
}

// Display a UTC epoch in zone `tz`, including the year.
export function formatInTz(utcMs: number, tz: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, { timeZone: tz, weekday: "short", year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(utcMs));
  } catch {
    return new Date(utcMs).toLocaleString(undefined, { weekday: "short", year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  }
}

export function validTz(tz: string): boolean {
  if (!tz) return false;
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; }
}

// Does the entered wall-clock actually EXIST in `tz`? A nonexistent time (the spring-forward gap, e.g.
// 02:30 on the US "spring forward" day) round-trips to a DIFFERENT wall clock, so we reject it. An
// ambiguous fall-back time (01:30 on the "fall back" day, which occurs twice) round-trips to itself and
// is accepted — zonedWallClockToUtc resolves it deterministically to a single instant.
export function wallClockExists(s: string, tz: string): boolean {
  if (!validTz(tz)) return false;
  const utc = datetimeLocalToUtc(s, tz);
  if (utc == null) return false;
  return toDatetimeLocalInTz(utc, tz) === s.slice(0, 16);
}

/** The days of a club are the days where it is: the zone most of its events were set in (the latest of them decides a tie). Null: none has one yet. */
export function clubTz(events: { tz?: string; createdAt?: number }[] | null | undefined): string | null {
  const n = new Map<string, [number, number]>(); for (const e of events || []) if (e?.tz && validTz(e.tz)) { const x = n.get(e.tz) || [0, 0]; n.set(e.tz, [x[0] + 1, Math.max(x[1], Number(e.createdAt) || 0)]); }
  return [...n].sort((a, b) => b[1][0] - a[1][0] || b[1][1] - a[1][1])[0]?.[0] || null;
}
/** The calendar day it is at `t` in that zone. */
export function dayIn(t: number, tz: string): { y: number; m: number; d: number } { const [y, m, d] = toDatetimeLocalInTz(t, tz).slice(0, 10).split("-").map(Number); return { y, m, d }; }
/** Midnight of that day there; a day or month out of range runs on into the next, as with Date. */
export function midnightIn(y: number, m: number, d: number, tz: string): number { const x = new Date(Date.UTC(y, m - 1, d)); return zonedWallClockToUtc(x.getUTCFullYear(), x.getUTCMonth() + 1, x.getUTCDate(), 0, 0, tz); }

export function deviceTz(): string {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; }
}
