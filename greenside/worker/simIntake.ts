// Simulator golf — the server's check on a simulator round before it is filed on the golfer's own account.
// Called by PUT /api/account/round after the round's truth was resolved. A round GS2 hosted live (everyday, outing,
// tournament) can never be relabelled as a simulator round, and a simulator round is always stored sealed (see
// src/lib/simRecord.ts), whatever the client sent beside it: other players' rows, a course card or a revision are dropped.
import { cleanSim, isSimulator, sealSim } from "../src/lib/simRecord.ts";
import { unresolvedCells } from "../src/lib/statValidity.ts";

/** null = not a simulator round, carry on. `snap` = store this record instead. `res` = refuse with this answer. */
export function intakeSim(snap: any, noLiveRound: boolean): { snap: any } | { res: Response } | null {
  if (snap.sim === undefined) return null;
  if (!noLiveRound) { delete snap.sim; return null; }
  const sim = isSimulator(snap) ? cleanSim(snap.sim) : null;
  if (!sim) return { res: Response.json({ ok: false, error: "bad-sim" }, { status: 422 }) };
  const bad = unresolvedCells(sim.scores, sim.stats).slice(0, 40).map((c) => ({ pid: String(snap.me || "ip1"), ...c }));
  if (bad.length) return { res: Response.json({ ok: false, error: "stats-invalid", reason: "putts-exceed", cells: bad }, { status: 422 }) };
  return { snap: sealSim(snap, sim) };
}
