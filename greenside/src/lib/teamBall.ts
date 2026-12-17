// WHS8 — the canonical team-ball score for formats where a SIDE plays one ball and either partner may record it
// (foursomes / alternate shot). PURE (no DOM, storage or network): the tournament Durable Object, the event
// screens and the Round screen's live match line read a side's hole the same way.
//
// For each hole the partners' recorded values are compared:
//   empty      nobody recorded the hole                       -> no team score
//   single     one partner recorded it                        -> that value
//   agreed     every recorded value is the same               -> that value
//   resolved   the committee recorded the team score for exactly these card values -> the committee's value
//   conflict   recorded values differ and no matching resolution:
//                strict (whs-2024.2, new events)  -> NO team score; the hole is unplayed for the match until the
//                                                    pair corrects a card or the committee resolves it
//                lenient (events locked earlier)  -> the lower value (their original arithmetic, kept unchanged)
//              Either way the conflict is reported, so the pair and the committee see it and finalization waits.
// A resolution only applies while the cards still hold the values it was made for: a later edit to either card
// re-opens the hole (fail closed), unless the edit makes the cards agree.
export interface TeamBallRes { v: number; cards: Record<string, number | null>; by?: string; at?: number; reason?: string | null }
export type TeamBallState = "empty" | "single" | "agreed" | "resolved" | "conflict";
export interface TeamBallConflict { hole: number; cards: Record<string, number | null> }

// The stable key of a side for resolutions: its golfers, sorted.
export const pairKey = (pids: string[]): string => [...pids].map(String).sort().join("+");

const scoreOf = (scores: Record<string, Record<string, number>>, pid: string, hole: number): number | null => {
  const v = Number(scores?.[pid]?.[hole]); return Number.isFinite(v) && v >= 1 ? v : null;
};
const sameCards = (a: Record<string, number | null>, b: Record<string, number | null>): boolean => {
  const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  for (const k of keys) if ((a?.[k] ?? null) !== (b?.[k] ?? null)) return false;
  return true;
};

export function teamBallHole(pids: string[], scores: Record<string, Record<string, number>>, hole: number, res: TeamBallRes | null | undefined, strict: boolean): { v: number | null; state: TeamBallState; cards: Record<string, number | null> } {
  const cards: Record<string, number | null> = {};
  for (const p of pids) cards[p] = scoreOf(scores, p, hole);
  const vs = Object.values(cards).filter((x): x is number => x != null);
  if (!vs.length) return { v: null, state: "empty", cards };
  const distinct = new Set(vs);
  if (distinct.size === 1) return { v: vs[0], state: vs.length > 1 ? "agreed" : "single", cards };
  if (res && Number.isFinite(Number(res.v)) && sameCards(res.cards, cards)) return { v: Number(res.v), state: "resolved", cards };
  return { v: strict ? null : Math.min(...vs), state: "conflict", cards };
}

// A side's team card over the given holes, and its unresolved conflicts.
export function teamBallCard(pids: string[], holeNums: number[], scores: Record<string, Record<string, number>>, res: Record<string, TeamBallRes> | null | undefined, strict: boolean): { card: (number | null)[]; conflicts: TeamBallConflict[]; resolved: number[] } {
  const conflicts: TeamBallConflict[] = []; const resolved: number[] = [];
  const card = holeNums.map((n) => {
    const h = teamBallHole(pids, scores, n, res?.[String(n)], strict);
    if (h.state === "conflict") conflicts.push({ hole: n, cards: h.cards });
    if (h.state === "resolved") resolved.push(n);
    return h.v;
  });
  return { card, conflicts, resolved };
}
