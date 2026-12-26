// LGSCHED9 — how an event's dates and off-date rules read to a golfer (schedule rows, event header, result tags).
import { CalendarClock } from "lucide-react";
import { leagueGames, SCORING_FORMATS, type LeagueEvent, type Season } from "../../lib/leagueCore";
import { advanceFrom, makeupDeadline, evWindow, isDate, type Timing } from "../../lib/leagueSchedule";

const fmtD = (d: string) => (isDate(d) ? new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }) : "—");
const fmtS = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
/** "Jun 8 – 14" for a window, "Tue, Jun 9" for a single day. */
export function eventWhen(ev: LeagueEvent): string {
  const w = evWindow(ev);
  if (ev.playMode !== "window" || w.windowStart === w.windowEnd) return fmtD(ev.date);
  return w.windowStart.slice(0, 7) === w.windowEnd.slice(0, 7) ? `${fmtS(w.windowStart)} – ${+w.windowEnd.slice(8)}` : `${fmtS(w.windowStart)} – ${fmtS(w.windowEnd)}`;
}
export const gameName = (id?: string | null) => leagueGames().find((g) => g.id === id)?.label || SCORING_FORMATS.find((x) => x.id === id)?.label || "";
/** Badges for a schedule row: special event, a game other than the season default, cancelled. */
export function eventBadges(ev: LeagueEvent, season: Season): string[] {
  const out: string[] = [];
  if (ev.status === "cancelled") return ["Cancelled"];
  const g = ev.rulesLock?.rules?.gameId || ev.gameId;
  if (g && g !== season.format) out.push(gameName(g));
  const m = ev.rulesLock?.rules?.multiplier || ev.special?.multiplier;
  if (ev.special || (m && m > 1)) out.push(`${ev.special?.label || "Special"} x${m}`);
  return out;
}
/** The plain-language "when can I play this" line on the event page. */
export function EventPlayLine({ ev, season }: { ev: LeagueEvent; season: Season }) {
  if (ev.status === "cancelled") return <p className="lgs-playline cancelled" role="status"><CalendarClock size={15} /> Cancelled{ev.cancelReason ? `: ${ev.cancelReason}` : ""}. It doesn't count in the standings.</p>;
  const p = season.play; const w = evWindow(ev);
  const on = ev.playMode === "window" && w.windowStart !== w.windowEnd ? `Play any day ${eventWhen(ev)}` : ev.playMode === "dayFlex" ? `Play ${fmtD(ev.date)} (other days ${fmtS(w.windowStart)} – ${fmtS(w.windowEnd)} with approval)` : `Play ${fmtD(ev.date)}`;
  const parts = [on];
  if (p?.advance) { const a = advanceFrom(ev, p, season.start); if (a && a < w.windowStart) parts.push(`ahead from ${fmtS(a)}`); }
  if (p?.makeup) { const m = makeupDeadline(ev, p, season.end); if (m && m > w.windowEnd) parts.push(`makeup until ${fmtS(m)}`); }
  if ((p?.advance || p?.makeup) && p.approval) parts.push("off-date rounds need approval");
  parts.push(p?.clubAssist ? "club suggestions allowed" : "distances only, no club suggestions");
  return <p className="lgs-playline"><CalendarClock size={15} /> {parts.join(" · ")}</p>;
}
export function TimingTag({ timing, playedOn }: { timing?: Timing; playedOn?: string }) {
  if (!timing || timing === "ontime") return null;
  const lab = timing === "advance" ? "Played ahead" : timing === "makeup" ? "Makeup" : "Other day";
  return <span className="lgs-tag" title={playedOn ? `Played ${fmtD(playedOn)}` : undefined}>{lab}{playedOn ? ` · ${fmtS(playedOn)}` : ""}</span>;
}
