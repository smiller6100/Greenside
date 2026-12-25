// Short labels for a Cup's two teams.
/** "Team USA" -> "USA", "Europe" -> "Europe". */
export const shortTeamName = (n: string): string => {
  const w = String(n || "").trim().split(/\s+/);
  return w[0]?.toLowerCase() === "team" && w.length > 1 ? w.slice(1).join(" ") : (w[0] || "");
};
/** Labels for the two teams that can always be told apart in words, not only by colour: the short name, the full
 *  name when the short ones collide ("Team Red" / "Team Red Two"), and an (A) / (B) suffix when the full names do too. */
export const teamPairLabels = (a: string, b: string): { A: string; B: string } => {
  const same = (x: string, y: string) => x.trim().toLowerCase() === y.trim().toLowerCase();
  const sa = shortTeamName(a), sb = shortTeamName(b);
  if (sa && sb && !same(sa, sb)) return { A: sa, B: sb };
  const fa = String(a || "").trim(), fb = String(b || "").trim();
  if (fa && fb && !same(fa, fb)) return { A: fa, B: fb };
  return { A: `${fa || "Team"} (A)`, B: `${fb || "Team"} (B)` };
};
