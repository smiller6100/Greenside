// COURSE-COMP — compact status lines for Course Management's Ryder Cup list, computed with the SAME pure Cup model the
// Cup screen uses (src/lib/cupState.ts); no second scoring implementation.
import { cupStanding } from "../src/lib/cupState.ts";

export function cupBoardSummary(state: any) {
  const st = cupStanding(state);
  const ms = state?.matches || [];
  const phase = state?.finalizedAt || st.complete ? "final" : st.started ? "live" : ms.length ? "ready" : (state?.roster || []).length ? "roster" : "setup";
  return {
    teams: { A: { name: state?.teams?.A?.name || "Team A", color: state?.teams?.A?.color || null }, B: { name: state?.teams?.B?.name || "Team B", color: state?.teams?.B?.color || null } },
    roster: (state?.roster || []).length, sessions: (state?.sessions || []).length, matches: ms.length, live: st.liveMatches,
    points: { A: st.banked.A, B: st.banked.B, total: st.totalPoints }, winner: st.winner, phase,
  };
}
