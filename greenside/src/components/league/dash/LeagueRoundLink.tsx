// LGDASH9 — a round started from a league week is an ordinary everyday round (Round.tsx unchanged); this is its one
// way back to the league: the top of the Leaderboard tab, styled like the tournament event link (ROUND8).
import { Trophy, ChevronRight } from "lucide-react";

export default function LeagueRoundLink({ state }: { state: any }) {
  const lg = state?.lgStart;
  if (!lg?.code) return null;
  const week = lg.eventName || (lg.date ? new Date(lg.date + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }) : "League week");
  return (
    <a className="r8-tourlink" href={`#/leagues/${lg.code}`} data-testid="lg9-roundlink">
      <Trophy size={16} aria-hidden="true" />
      <span className="r8-tl-txt"><b>{lg.league || "League"}</b><span>{week} · standings and your card</span></span>
      <ChevronRight size={18} aria-hidden="true" />
    </a>
  );
}
