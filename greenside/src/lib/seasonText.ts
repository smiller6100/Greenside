// A league season's dates and default name, as text.
const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);
const fmtD = (d: string, y = false) => (isDate(d) ? new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", ...(y ? { year: "numeric" } : {}), timeZone: "UTC" }) : "—");
/** The end always carries its year; the start does too when the season crosses New Year, so
 *  "Mon, Dec 14, 2026 – Sun, Jan 10, 2027" is never shown as if both dates were in 2027. */
export const seasonSpan = (a: string, b: string) => `${fmtD(a, isDate(a) && isDate(b) && a.slice(0, 4) !== b.slice(0, 4))} – ${fmtD(b, true)}`;
/** "2026 Season", or "2026–27 Season" for one that crosses New Year. */
export const seasonDefaultName = (a: string, b: string) => (!isDate(b) || a.slice(0, 4) === b.slice(0, 4) ? `${a.slice(0, 4)} Season` : `${a.slice(0, 4)}–${b.slice(2, 4)} Season`);
