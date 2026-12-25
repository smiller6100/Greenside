// A test round is "finished" once it was ended, "all holes scored" once every golfer has a score on every hole of the
// card (nobody has to press End round for the list to stop calling it in progress), otherwise "in progress".
export function testRoundState(r: { ended?: boolean; holes?: number | null; players?: { thru: number }[] }): string {
  if (r.ended) return "finished";
  const n = Number(r.holes) || 0, ps = r.players || [];
  return n > 0 && ps.length > 0 && ps.every((p) => Number(p.thru) >= n) ? "all holes scored" : "in progress";
}
