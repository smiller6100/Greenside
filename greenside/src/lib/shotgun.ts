// Dependency-free so worker/GolfRound.ts (also loaded directly by node in tests) can import it.
// P11 — owner shotgun rule: compress a small field from the BACK so groups finish together near the clubhouse,
// and double a hole only when the field needs it.
//   n <= holes : hole 1 plus the last n-1 holes      (2 -> 1,18 · 4 -> 1,16,17,18 · 10 -> 1,10..18 · 18 -> one each)
//   n >  holes : every hole once, then doubles in course order from hole 1 (19 -> 1A,1B · 20 -> 1A,1B,2A,2B)
// Doubled holes read "A"/"B" (A tees off first); a single group's label is the bare hole number.
// Groups take the slots in play-board order: 1A, 1B, 2A, 2B, 3, 4 ... Positions are 1-based along the course.
export function shotgunSlots(n: number, positions: number[]): { pos: number; suffix: "" | "A" | "B" }[] {
  const H = positions.length;
  if (!H || n <= 0) return [];
  let chosen: number[];
  let doubled = new Set<number>();
  if (n <= H) chosen = n === 1 ? [positions[0]] : [positions[0], ...positions.slice(H - (n - 1))];
  else { chosen = positions.slice(); doubled = new Set(positions.slice(0, Math.min(H, n - H))); }
  const out: { pos: number; suffix: "" | "A" | "B" }[] = [];
  for (const p of chosen) { if (doubled.has(p)) out.push({ pos: p, suffix: "A" }, { pos: p, suffix: "B" }); else out.push({ pos: p, suffix: "" }); }
  return out;
}
