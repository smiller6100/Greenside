// OWNER5B (PREMIUM #10) — where a reopened round lands.
// A golfer who has already scored at least one hole resumes on the Scorecard tab, on the next hole they have not
// scored, walked in their own play order (a shotgun / two-tee group starts at `startIdx` and wraps past the last
// card hole). With every hole scored, they land on the last hole of their play order. A golfer with no scores yet
// (a fresh round) and a spectator keep the default landing.
import { playStep } from "./holeNav";

export function resumeHoleIdx(
  course: { num: number }[] | null | undefined,
  myScores: Record<string | number, unknown> | null | undefined,
  startIdx = 0,
): number | null {
  const n = Array.isArray(course) ? course.length : 0;
  if (!n || !myScores) return null;
  const has = (i: number) => myScores[course![i].num] != null;
  const s = startIdx > 0 && startIdx < n ? startIdx : 0;
  let anyScored = false;
  for (let k = 0; k < n; k++) if (has(k)) { anyScored = true; break; }
  if (!anyScored) return null;
  let i = s;
  for (let k = 0; k < n; k++) {
    if (!has(i)) return i;
    const nx = playStep(i, n, s, 1);
    if (nx === i) break;
    i = nx;
  }
  return (s - 1 + n) % n; // every hole scored: the last hole of the play order
}
