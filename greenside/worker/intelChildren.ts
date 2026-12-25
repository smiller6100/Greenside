// [INTEL8] Tournament child rounds for the unified course-intelligence field.
// A multi-round tournament plays rounds 2..N in their own scoring objects (`<code>R<n>`, worker/tournament.ts
// childCode). INTEL-NAV read them one after another and stopped at R8. The field now reads every child the
// tournament says it has (state.tourRounds, set from the authoritative round list), in parallel, with a hard cap
// far above the configured maximum (tournament config clamps rounds to 4, or 5 for a knockout) so a corrupt
// count can never fan out without bound.
export const TOUR_CHILD_MAX = 12;
export function childCodes(parent: string, rounds: number): { n: number; code: string }[] {
  const p = String(parent || "").toUpperCase();
  const nR = Math.max(1, Math.min(TOUR_CHILD_MAX, Math.floor(Number(rounds) || 1)));
  const out: { n: number; code: string }[] = [];
  for (let n = 2; n <= nR; n++) out.push({ n, code: `${p}R${n}` });
  return out;
}
