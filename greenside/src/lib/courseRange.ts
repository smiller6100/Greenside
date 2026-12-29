// Is the golfer at this course? A phone's position is right wherever the phone is: opened at home, a hole is truly 67,000 yards
// away. That is no golf distance, so nothing is measured from there: the hole view goes back to the mapped tee, exactly as before
// GPS, and says so (HoleExperience). Decided from the nearest mapped point of ANY hole of the round, never from how far the golfer
// is from the hole on screen or from its fairway: a ball two fairways over is still golf.
import { getDistUnit } from "./prefs";

/** One mile. The longest courses are well under two miles across, and a round with only some holes mapped still has one nearer than this. */
export const AWAY_M = 1609;
/** No hole is longer than this. A club or a plays-like number for more says nothing (the distance itself is still shown). */
export const PLAY_MAX_YDS = 1000;

type Pt = number[] | null | undefined; // [lat, lng]
const RAD = Math.PI / 180;
export function metresApart(a: number[], b: number[]): number {
  const s = Math.sin(((b[0] - a[0]) * RAD) / 2) ** 2 + Math.cos(a[0] * RAD) * Math.cos(b[0] * RAD) * Math.sin(((b[1] - a[1]) * RAD) / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(s)));
}
/** Metres to the course when the golfer is away from it; null when they are at it, or when nothing is mapped to tell by. */
export function awayFromCourse(at: { lat: number; lng: number } | null | undefined, holes: { tee?: Pt; greenC?: Pt; line?: number[][] | null }[] | null | undefined): number | null {
  if (!at || !Array.isArray(holes)) return null; let near = Infinity;
  for (const h of holes) for (const p of [h?.tee, h?.greenC, ...(h?.line || [])]) if (Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])) near = Math.min(near, metresApart([at.lat, at.lng], p));
  return near !== Infinity && near > AWAY_M ? near : null;
}
/** "38 mi", "1.4 mi", "62 km": in the golfer's own system. */
export function awayText(m: number): string { const v = m / (getDistUnit() === "m" ? 1000 : 1609.344); return `${v < 10 ? Math.round(v * 10) / 10 : Math.round(v).toLocaleString("en-US")} ${getDistUnit() === "m" ? "km" : "mi"}`; }
