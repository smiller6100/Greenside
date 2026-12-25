// ROUND8 (owner5b NOTES "For review" §3) — ONE clear return path from a tournament round to its event. It sits at the
// top of the round's Leaderboard tab (where a golfer looks for the field), replacing the "Tournament leaderboard"
// button that was buried in the Leave sheet. The TourJoinSheet's "Open the event page" link stays: it appears only
// when the entrant flow cannot continue here (registration / sign-in / check-in live on the event page).
import { Trophy, ChevronRight } from "lucide-react";

export default function TourEventLink({ code, state }: { code: string; state: any }) {
  if (!state?.tournament) return null;
  const parent = String(state.tourParent || code);
  const name = String(state.name || "Tournament").split(" · Round ")[0];
  return (
    <a className="r8-tourlink" href={`#/t/${parent}`}>
      <Trophy size={16} aria-hidden="true" />
      <span className="r8-tl-txt"><b>Event leaderboard</b><span>{name}</span></span>
      <ChevronRight size={18} aria-hidden="true" />
    </a>
  );
}
