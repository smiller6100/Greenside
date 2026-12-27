// Package 13 (K) — a planned round, in words and as a calendar entry. Pure: the server and the app share it.
// A plan is a PROPOSED time between golfers. Nothing here books a tee time, and every text says so.
// Dates and times are the course's own wall clock ("2027-05-08", "08:30"): they are never converted between zones.
export type PlayCourse = { id?: string | null; name: string; where?: string; lat?: number | null; lng?: number | null };
export type PlayCore = { id?: string; title?: string; course: PlayCourse | null; date: string | null; time: string | null; holes: 9 | 18; note?: string; booked?: boolean; cancelled?: boolean; rev?: number };
export type Reply = "in" | "maybe" | "out";
export const REPLY_LABEL: Record<Reply, string> = { in: "I'm in", maybe: "Maybe", out: "Can't make it" };

export const validDate = (v: unknown): string | null => { const s = String(v ?? ""); if (!/^\d{4}-\d\d-\d\d$/.test(s)) return null; const d = new Date(s + "T12:00:00Z"); return !isNaN(+d) && d.toISOString().slice(0, 10) === s ? s : null; };
export const validTime = (v: unknown): string | null => { const s = String(v ?? ""); return /^([01]\d|2[0-3]):[0-5]\d$/.test(s) ? s : null; };
const at = (d: string) => new Date(d + "T12:00:00Z");
const fmt = (d: string, o: Intl.DateTimeFormatOptions) => at(d).toLocaleDateString("en-US", { timeZone: "UTC", ...o });
export const timeText = (t: string): string => { const [h, m] = t.split(":").map(Number); return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };
export const dateText = (d: string): string => fmt(d, { weekday: "short", month: "short", day: "numeric" });
/** "Sat, May 8 at 8:30 AM", with what is still open said plainly. */
export function whenText(p: Pick<PlayCore, "date" | "time">): string {
  if (!p.date) return p.time ? `Date to be decided, ${timeText(p.time)}` : "Date to be decided";
  return p.time ? `${dateText(p.date)} at ${timeText(p.time)}` : `${dateText(p.date)}, time to be decided`;
}
export const titleOf = (p: PlayCore): string => p.title || "Golf"; // P14-E: the date says the day; the name is the organizer's
/** The text a golfer sends. Short, and readable without opening the link. */
export function inviteText(p: PlayCore): string {
  const day = p.date ? fmt(p.date, { weekday: "long", month: "long", day: "numeric" }) : "Date to be decided";
  return [`${titleOf(p)}?`, p.course ? p.course.name : "Course to be decided", p.time ? `${day} at ${timeText(p.time)}` : day, `${p.holes} holes`, "Let me know if you're in."].join("\n");
}
export const placeText = (p: PlayCore) => (p.course ? [p.course.name, p.course.where].filter(Boolean).join(", ") : "");
const detail = (p: PlayCore, url: string) => [`${p.holes} holes`, p.booked ? "Tee time booked by the organizer." : "Proposed time. No tee time has been booked.", p.note || "", url].filter(Boolean).join("\n");
const span = (p: PlayCore) => (p.holes === 9 ? 135 : 270); // minutes
const compact = (d: Date) => d.toISOString().replace(/[-:]/g, "").slice(0, 15);
function times(p: PlayCore): { start: string; end: string; allDay: boolean } | null {
  if (!p.date) return null;
  if (!p.time) return { start: p.date.replace(/-/g, ""), end: new Date(+at(p.date) + 86400000).toISOString().slice(0, 10).replace(/-/g, ""), allDay: true };
  const s = new Date(`${p.date}T${p.time}:00Z`); // arithmetic only; written out as floating local time
  return { start: compact(s), end: compact(new Date(+s + span(p) * 60000)), allDay: false };
}
export function googleCalendarUrl(p: PlayCore, url: string): string | null {
  const t = times(p); if (!t) return null;
  const q = new URLSearchParams({ action: "TEMPLATE", text: titleOf(p), dates: `${t.start}/${t.end}`, details: detail(p, url), location: placeText(p) });
  return "https://calendar.google.com/calendar/render?" + q.toString();
}
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
// RFC 5545 lines are at most 75 octets; longer ones continue on a line that starts with a space.
function fold(line: string): string {
  const enc = new TextEncoder(); let out = "", n = 0;
  for (const ch of line) { const w = enc.encode(ch).length; if (n + w > 73) { out += "\r\n "; n = 1; } out += ch; n += w; }
  return out;
}
/** One event. The same id and a rising sequence, so adding a changed plan again updates the entry instead of doubling it. */
export function icsFor(p: PlayCore & { id: string }, url: string, stamp: number): string | null {
  const t = times(p); if (!t) return null;
  const L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//GS2//Play//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "BEGIN:VEVENT", `UID:play-${p.id}@gs2`, `SEQUENCE:${p.rev || 0}`, `DTSTAMP:${compact(new Date(stamp))}Z`,
    t.allDay ? `DTSTART;VALUE=DATE:${t.start}` : `DTSTART:${t.start}`, t.allDay ? `DTEND;VALUE=DATE:${t.end}` : `DTEND:${t.end}`, `SUMMARY:${esc(titleOf(p))}`, ...(p.course ? [`LOCATION:${esc(placeText(p))}`] : []), `DESCRIPTION:${esc(detail(p, url))}`, `URL:${url}`,
    `STATUS:${p.cancelled ? "CANCELLED" : p.booked ? "CONFIRMED" : "TENTATIVE"}`,
    ...(p.cancelled ? [] : ["BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${esc(titleOf(p))}`, t.allDay ? "TRIGGER:-PT12H" : "TRIGGER:-PT2H", "END:VALARM"]), "END:VEVENT", "END:VCALENDAR"];
  return L.map(fold).join("\r\n") + "\r\n";
}
