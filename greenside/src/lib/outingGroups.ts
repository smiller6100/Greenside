// How many foursomes an outing offers at sign-up. The organizer sets the number when creating the outing
// (`groupCount`); a group the organizer has already filled beyond it stays joinable. An outing made without a number
// (older rounds, other creation paths) keeps the full range. Shared by the join sheet and the round object.
export const OUTING_GROUPS_MAX = 36;
export function outingGroupLimit(state: { outing?: boolean; groupCount?: number | null; players?: { group?: string | null }[] } | null | undefined): number {
  const n = Number(state?.groupCount);
  if (!state?.outing || !Number.isInteger(n) || n < 1) return OUTING_GROUPS_MAX;
  let top = n; for (const p of state.players || []) { const g = parseInt(String(p?.group ?? ""), 10); if (Number.isInteger(g) && g > top) top = g; }
  return Math.min(OUTING_GROUPS_MAX, top);
}
/** Is this a group a golfer may put themselves in? (Group labels are "1".."36".) */
export const outingGroupOpen = (state: Parameters<typeof outingGroupLimit>[0], group: unknown): boolean => { const g = parseInt(String(group ?? ""), 10); return Number.isInteger(g) && g >= 1 && String(g) === String(group) && g <= outingGroupLimit(state); };
