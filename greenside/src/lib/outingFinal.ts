// P15 — does an outing have a result? One rule for the server (worker/compDelete.ts: kept, never deleted) and for the
// button that offers Archive or Delete. Every format counts: own ball, best ball, best 2 and scramble (one team card).
/** Every card with a score on it, as the holes it has: the golfers' own and, in a scramble, the teams'. */
export const cardsIn = (st: any): number[][] => [...Object.values<any>(st?.scores || {}), ...Object.values<any>(st?.teamScores || {})].map((c) => (c ? Object.entries(c).filter(([, v]) => Number(v) > 0).map(([h]) => Number(h)) : [])).filter((c) => c.length);
/** The team cards of a best ball or best 2 outing: a hole counts once enough of the group have a score on it. */
const teamCards = (st: any): number[][] => {
  const need = st?.teamMode === "bestball" ? 1 : st?.teamMode === "best2" ? 2 : 0; if (!need) return [];
  const g: Record<string, Record<string, number>> = {};
  for (const p of st.players || []) for (const [h, v] of Object.entries(st.scores?.[p?.id] || {})) if (Number(v) > 0) { const row = (g[String(p.group || "1")] ||= {}); row[h] = (row[h] || 0) + 1; }
  return Object.values(g).map((row) => Object.keys(row).filter((h) => row[h] >= need).map(Number));
};
/** An outing's result: it was ended with scores in it, or a golfer or a team finished their card. */
export const outingFinal = (st: any, ended: boolean): boolean => {
  const nums: number[] = (Array.isArray(st?.course) ? st.course : []).map((h: any) => Number(h?.num)).filter((n: number) => n > 0), cards = cardsIn(st);
  return cards.length > 0 && (ended || (nums.length > 0 && [...cards, ...teamCards(st)].some((c) => nums.every((h) => c.includes(h)))));
};
